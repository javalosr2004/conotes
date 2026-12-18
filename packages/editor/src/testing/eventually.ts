export async function eventually<T>(read: () => T | null): Promise<T> {
  const until = Date.now() + 10_000;
  for (;;) {
    const value = read();
    if (value !== null) return value;
    if (Date.now() > until) throw new Error("It never happened");
    await new Promise((done) => setTimeout(done, 5));
  }
}
