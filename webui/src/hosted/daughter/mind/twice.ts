/** Get something from the network, and where that fails try once more after a moment. */
export async function twice<T>(get: () => Promise<T>): Promise<T> {
  try { return await get(); } catch { await new Promise((done) => setTimeout(done, 1200)); return get(); }
}
