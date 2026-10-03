/** "1 item", "3 items"; `many` for a word that does not just take an s. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
