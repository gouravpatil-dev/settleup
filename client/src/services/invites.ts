import { apiFetch } from "./api";
import type { Group, Invite, InvitePreview } from "../types";

export function getInvite(groupId: string): Promise<{ invite: Invite | null }> {
  return apiFetch(`/groups/${groupId}/invite`);
}

/** Replaces the group's current link, if it has one. */
export function createInvite(groupId: string): Promise<{ invite: Invite }> {
  return apiFetch(`/groups/${groupId}/invite`, { method: "POST" });
}

export function deleteInvite(groupId: string): Promise<void> {
  return apiFetch(`/groups/${groupId}/invite`, { method: "DELETE" });
}

export function previewInvite(token: string): Promise<{ invite: InvitePreview }> {
  return apiFetch(`/invites/${encodeURIComponent(token)}`);
}

export function acceptInvite(token: string): Promise<{ group: Group; joined: boolean }> {
  return apiFetch(`/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
}
