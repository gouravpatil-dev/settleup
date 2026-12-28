import type Database from "better-sqlite3";
import { UserRepository, toPublicUser } from "../repositories/UserRepository.js";
import { SessionRepository } from "../repositories/SessionRepository.js";
import { PasswordResetRepository } from "../repositories/PasswordResetRepository.js";
import { hashPassword, comparePassword } from "../utils/password.js";
import { AppError, ConflictError, UnauthorizedError } from "../utils/AppError.js";
import type { AuthenticatedUser, PublicUser } from "../types/domain.js";

export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const RESET_TTL_MS = 1000 * 60 * 60; // 1 hour
/**
 * Unused links one account can have at a time. The rate limits count per
 * IP address; this stops many addresses from flooding someone's inbox.
 */
export const MAX_LIVE_RESETS = 5;

export class AuthService {
  private readonly users: UserRepository;
  private readonly sessions: SessionRepository;

  private readonly resets: PasswordResetRepository;

  constructor(private readonly db: Database.Database) {
    this.users = new UserRepository(db);
    this.sessions = new SessionRepository(db);
    this.resets = new PasswordResetRepository(db);
  }

  async register(params: {
    email: string;
    name: string;
    password: string;
  }): Promise<{ user: PublicUser; sessionId: string; expiresAt: string }> {
    const existing = this.users.findByEmail(params.email);
    if (existing) {
      throw new ConflictError("An account with this email already exists");
    }

    const passwordHash = await hashPassword(params.password);
    const userRow = this.users.create({
      email: params.email,
      name: params.name,
      passwordHash,
    });

    const session = this.sessions.create(userRow.id, SESSION_TTL_MS);
    return { user: toPublicUser(userRow), sessionId: session.id, expiresAt: session.expires_at };
  }

  async login(params: {
    email: string;
    password: string;
  }): Promise<{ user: PublicUser; sessionId: string; expiresAt: string }> {
    const userRow = this.users.findByEmail(params.email);
    // Same error for "no such user" and "wrong password" — never reveal
    // which one it was, to avoid leaking which emails are registered.
    if (!userRow) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const valid = await comparePassword(params.password, userRow.password_hash);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const session = this.sessions.create(userRow.id, SESSION_TTL_MS);
    return { user: toPublicUser(userRow), sessionId: session.id, expiresAt: session.expires_at };
  }

  logout(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  /** Returns null when no email should be sent; callers mustn't tell the visitor which. */
  requestPasswordReset(email: string): { token: string; email: string; name: string } | null {
    const user = this.users.findByEmail(email);
    if (!user || this.resets.countValid(user.id) >= MAX_LIVE_RESETS) return null;
    return { token: this.resets.create(user.id, RESET_TTL_MS), email: user.email, name: user.name };
  }

  /**
   * Sets the new password, ends every session the account had (whoever
   * was logged in may be why it's being reset) and logs this visitor in.
   * Logging in straight away matters: someone who just used up their
   * login attempts would otherwise still be locked out.
   */
  async resetPassword(params: { token: string; password: string }): Promise<{
    user: PublicUser;
    sessionId: string;
    expiresAt: string;
    endedSessionIds: string[];
  }> {
    const expired = () =>
      new AppError("This reset link has expired or was already used. Request a new one.", 410);
    // Checked before the slow hash, and again after it in case the same
    // link was used in the meantime.
    if (!this.resets.findValidUserId(params.token)) throw expired();
    const passwordHash = await hashPassword(params.password);

    return this.db.transaction(() => {
      const userId = this.resets.findValidUserId(params.token);
      if (!userId) throw expired();
      this.users.updatePassword(userId, passwordHash);
      this.resets.deleteAllForUser(userId);
      const endedSessionIds = this.sessions.deleteAllForUser(userId);
      const session = this.sessions.create(userId, SESSION_TTL_MS);
      return {
        user: toPublicUser(this.users.findById(userId)!),
        sessionId: session.id,
        expiresAt: session.expires_at,
        endedSessionIds,
      };
    })();
  }

  /** Resolves a session cookie value to the authenticated user, or undefined. */
  resolveSession(sessionId: string): AuthenticatedUser | undefined {
    const session = this.sessions.findValid(sessionId);
    if (!session) return undefined;

    const userRow = this.users.findById(session.user_id);
    if (!userRow) return undefined;

    return { id: userRow.id, email: userRow.email, name: userRow.name };
  }
}
