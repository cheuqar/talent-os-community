// A substring may be literally present but say something else if cut out of
// a word, identifier or quantity. Chinese phrases need no surrounding spaces.
const word = /[\p{Script=Latin}\p{M}\p{Nd}_]/u;
const numeral = /[\p{Nd}零〇一二三四五六七八九十百千萬億兩]/u;

export function cutsToken(text, at) {
  if (at <= 0 || at >= text.length) return false;
  const left = text[at - 1];
  const right = text[at];
  if (word.test(left) && word.test(right)) return true;
  if (numeral.test(left) && numeral.test(right)) return true;
  if (/[\uD800-\uDBFF]/u.test(left) && /[\uDC00-\uDFFF]/u.test(right))
    return true;

  const before = text.slice(Math.max(0, at - 2), at);
  const after = text.slice(at, at + 2);
  // Keep decimal fractions, group separators and numeric dates together.
  if (/\p{Nd}/u.test(left)) {
    if (/^[.,．，:/-]\p{Nd}/u.test(after) || /[%％‰]/u.test(right)) return true;
  }
  if (/\p{Nd}/u.test(right)) {
    if (/\p{Nd}[.,．，:/-]$/u.test(before) || /[\p{Sc}−+-]/u.test(left))
      return true;
  }
  // Preserve a negating contraction and technical tokens such as C++,
  // C# and Node.js. The surrounding Chinese text remains unsegmented.
  return (
    (/n$/iu.test(before) && /^['’]t/iu.test(after)) ||
    (left === "+" && right === "+") ||
    (word.test(left) && /^[+#]/u.test(after)) ||
    (word.test(left) && /^\.[a-z]/iu.test(after)) ||
    (word.test(right) && /[a-z]\.$/iu.test(before))
  );
}

// Prefer a complete word or quantity. An identifier longer than an entire
// excerpt is clipped only for navigation; its incomplete text is omitted.
export function completeBoundary(text, start, limit) {
  for (let at = limit; at > start; at--) {
    if (!cutsToken(text, at)) return at;
  }
  return /[\uD800-\uDBFF]/u.test(text[limit - 1]) ? limit - 1 : limit;
}

export function completeExcerpt(original, start, end, displayed = original) {
  let from = start,
    to = end;
  while (from < to && cutsToken(original, from)) from++;
  while (to > from && cutsToken(original, to)) to--;
  return displayed.slice(from, to);
}

export function isCitableSpan(sourceText, quote) {
  if (
    typeof sourceText !== "string" ||
    typeof quote !== "string" ||
    !quote.trim()
  )
    return false;
  // A later complete occurrence is valid even if the first is nested.
  for (
    let at = sourceText.indexOf(quote);
    at >= 0;
    at = sourceText.indexOf(quote, at + 1)
  )
    if (!cutsToken(sourceText, at) && !cutsToken(sourceText, at + quote.length))
      return true;
  return false;
}
