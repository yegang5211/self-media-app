let count = 0

export function lockScroll(): void {
  if (count === 0) document.body.style.overflow = 'hidden'
  count += 1
}

export function unlockScroll(): void {
  count = Math.max(0, count - 1)
  if (count === 0) document.body.style.overflow = ''
}
