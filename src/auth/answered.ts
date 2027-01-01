/** how long a press waits for an answer before it says there was none */
const LONG_ENOUGH = 20_000

/** An answer, or an error that counts as none. What was asked may still be done later on. */
export function answered<T>(asked: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, give) => {
    timer = setTimeout(() => give(new Error('nobody answered')), LONG_ENOUGH)
  })
  return Promise.race([asked, late]).finally(() => clearTimeout(timer))
}
