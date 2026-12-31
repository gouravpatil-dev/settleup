import type Database from "better-sqlite3";
import { GroupRepository } from "../repositories/GroupRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { GroupInviteRepository } from "../repositories/GroupInviteRepository.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { AppError, ForbiddenError, NotFoundError, ConflictError } from "../utils/AppError.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { BalanceService } from "./BalanceService.js";
import type {
  GroupInviteRow,
  GroupMemberWithUser,
  InvitePreview,
  PublicGroup,
  PublicInvite,
} from "../types/domain.js";

export const INVITE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const toPublicInvite = (row: GroupInviteRow): PublicInvite => ({
  token: row.token,
  expiresAt: row.expires_at,
});

export class GroupService {
  private readonly groups: GroupRepository;
  private readonly members: GroupMemberRepository;
  private readonly invites: GroupInviteRepository;
  private readonly users: UserRepository;
  private readonly balances: BalanceService;

  constructor(private readonly db: Database.Database) {
    this.balances = new BalanceService(db);
    this.groups = new GroupRepository(db);
    this.members = new GroupMemberRepository(db);
    this.invites = new GroupInviteRepository(db);
    this.users = new UserRepository(db);
  }

  createGroup(params: { name: string; ownerId: string }): PublicGroup {
    const group = this.groups.create({ name: params.name, createdBy: params.ownerId });
    this.members.add({ groupId: group.id, userId: params.ownerId, role: "owner" });
    return group;
  }

  listGroupsForUser(userId: string): PublicGroup[] {
    return this.groups.listForUser(userId);
  }

  /** Throws NotFoundError if the group doesn't exist or the user isn't a member —
   *  deliberately the same error either way, so membership can't be probed for. */
  getGroupForMember(groupId: string, userId: string): PublicGroup {
    const group = this.groups.findById(groupId);
    const membership = this.members.findMembership(groupId, userId);
    if (!group || !membership) {
      throw new NotFoundError("Group");
    }
    return group;
  }

  renameGroup(groupId: string, userId: string, name: string): PublicGroup {
    this.requireOwner(groupId, userId);
    return this.groups.rename(groupId, name);
  }

  deleteGroup(groupId: string, userId: string): void {
    this.requireOwner(groupId, userId);
    this.groups.delete(groupId); // ON DELETE CASCADE removes memberships
  }

  listMembers(groupId: string, userId: string): GroupMemberWithUser[] {
    this.getGroupForMember(groupId, userId); // ensures requester is a member
    return this.members.listForGroup(groupId);
  }

  addMember(groupId: string, requesterId: string, memberEmail: string): GroupMemberWithUser {
    this.requireOwner(groupId, requesterId);

    const user = this.users.findByEmail(memberEmail);
    if (!user) {
      throw new NotFoundError("User with that email");
    }

    const existing = this.members.findMembership(groupId, user.id);
    if (existing) {
      throw new ConflictError("User is already a member of this group");
    }

    this.members.add({ groupId, userId: user.id, role: "member" });
    return this.members
      .listForGroup(groupId)
      .find((m) => m.userId === user.id)!;
  }

  /** The owner can remove anyone; everyone else can only remove themselves (leave). */
  removeMember(groupId: string, requesterId: string, targetUserId: string): void {
    const leaving = requesterId === targetUserId;
    if (leaving) requireGroupMembership(this.members, groupId, requesterId);
    else this.requireOwner(groupId, requesterId);

    const target = this.members.findMembership(groupId, targetUserId);
    if (!target) {
      throw new NotFoundError("Membership");
    }

    if (target.role === "owner" && this.members.countOwners(groupId) <= 1) {
      throw new ForbiddenError("Cannot remove the last owner of a group");
    }

    // Removing someone who still owes or is owed money would orphan
    // their balance: it would still count in the group's totals, but
    // nobody could record a settlement with them any more (settlements
    // require membership). Make the group settle with them first.
    const targetBalance = this.balances
      .getGroupBalances(groupId, requesterId)
      .find((b) => b.userId === targetUserId);
    if (targetBalance && targetBalance.balance !== 0) {
      throw new ConflictError(
        leaving
          ? "You still have an unsettled balance. Settle up before leaving."
          : "This member still has an unsettled balance. Settle up with them before removing them."
      );
    }

    // Someone removed may still have the invite link, which would let them
    // straight back in, so it stops working too. Leaving is their own
    // choice, so then the link stays.
    this.db.transaction(() => {
      this.members.remove(groupId, targetUserId);
      if (!leaving) this.invites.delete(groupId);
    })();
  }

  /** The group's live invite link, if it has one. Owner only, like adding members. */
  getInvite(groupId: string, requesterId: string): PublicInvite | null {
    this.requireOwner(groupId, requesterId);
    const invite = this.invites.findValidForGroup(groupId);
    return invite ? toPublicInvite(invite) : null;
  }

  /** Makes a new link. Any earlier one stops working. */
  createInvite(groupId: string, requesterId: string): PublicInvite {
    this.requireOwner(groupId, requesterId);
    return toPublicInvite(
      this.invites.replace({ groupId, createdBy: requesterId, ttlMs: INVITE_TTL_MS })
    );
  }

  deleteInvite(groupId: string, requesterId: string): void {
    this.requireOwner(groupId, requesterId);
    this.invites.delete(groupId);
  }

  previewInvite(token: string): InvitePreview {
    const invite = this.requireInvite(token);
    return {
      groupName: this.groups.findById(invite.group_id)!.name,
      invitedBy: this.users.findById(invite.created_by)!.name,
      memberCount: this.members.listForGroup(invite.group_id).length,
      expiresAt: invite.expires_at,
    };
  }

  /** Using a link twice is fine: joined is false if they were already in. */
  acceptInvite(token: string, userId: string): { group: PublicGroup; joined: boolean } {
    const { group_id: groupId } = this.requireInvite(token);
    const joined = !this.members.findMembership(groupId, userId);
    if (joined) this.members.add({ groupId, userId, role: "member" });
    return { group: this.groups.findById(groupId)!, joined };
  }

  private requireInvite(token: string): GroupInviteRow {
    const invite = this.invites.findValidByToken(token);
    if (!invite) {
      throw new AppError("This invite link has expired or been turned off. Ask for a new one.", 404);
    }
    return invite;
  }

  private requireOwner(groupId: string, userId: string): void {
    requireGroupMembership(this.members, groupId, userId);
    const membership = this.members.findMembership(groupId, userId)!;
    if (membership.role !== "owner") {
      throw new ForbiddenError("Only the group owner can do this");
    }
  }
}
