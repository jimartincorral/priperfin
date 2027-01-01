/**
 * A pure function of a text that keeps its answers: the same descriptions and
 * days are looked at again and again, for each bill, loan and rule there is.
 */
export function remember<T>(
  work: (text: string) => T,
  most = 20_000,
): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    let answer = known.get(text);
    if (answer === undefined) {
      answer = work(text);
      if (known.size >= most) known.clear();
      known.set(text, answer);
    }
    return answer;
  };
}
