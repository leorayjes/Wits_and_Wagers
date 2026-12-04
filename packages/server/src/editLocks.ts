// Which socket has which imported set open in the editor (SPEC C-14; ARCHITECTURE AD-26).
// Server-wide like the library (AD-16), in memory like games (AD-7). One set per socket.

export class EditLocks {
  /** Set id → the socket id editing it. */
  private readonly bySet = new Map<string, string>();

  /**
   * Locks `setId` for `owner`, releasing any other set that owner held. Returns false if
   * another socket holds it.
   */
  acquire(setId: string, owner: string): boolean {
    const current = this.bySet.get(setId);
    if (current !== undefined && current !== owner) return false;
    this.release(owner);
    this.bySet.set(setId, owner);
    return true;
  }

  /** Ends every lock `owner` holds. Returns the set ids that were unlocked. */
  release(owner: string): string[] {
    const released: string[] = [];
    for (const [setId, holder] of this.bySet) {
      if (holder !== owner) continue;
      this.bySet.delete(setId);
      released.push(setId);
    }
    return released;
  }

  /** Whether a socket other than `owner` holds the set's lock (owner null: any socket). */
  lockedAgainst(setId: string, owner: string | null): boolean {
    const holder = this.bySet.get(setId);
    return holder !== undefined && holder !== owner;
  }

  isLocked(setId: string): boolean {
    return this.bySet.has(setId);
  }

  /** Forgets a set that no longer exists. */
  forget(setId: string): void {
    this.bySet.delete(setId);
  }
}
