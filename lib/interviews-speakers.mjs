// A candidate name is valid evidence only at human review. Never pass a
// current profile name when resolving an older revision.
export const speakerRoles = ["candidate", "interviewer", "unidentified"];

export function speakerRoleAtReview(label, candidate) {
  const speaker = label.trim();
  if (/^(候選人|應徵者|candidate|interviewee)$/iu.test(speaker))
    return "candidate";
  if (/^(面試官|面試員|招聘顧問|interviewer|recruiter)$/iu.test(speaker))
    return "interviewer";
  return candidate && speaker === candidate.trim()
    ? "candidate"
    : "unidentified";
}

// A voice ID belongs to one recording revision only. Older transcripts and
// individually corrected turns use their literal labels as editable groups.
export const voiceKey = (turn) =>
  turn.voiceId ? "voice-" + turn.voiceId : "label-" + turn.speaker;

// A bulk action can fill an open role. Only the per-turn control may change
// an attested role, a deliberate Unidentified choice or a flagged passage.
const openRole = (turn) =>
  !turn.roleLocked &&
  !turn.overlap &&
  !turn.uncertain &&
  (!turn.speakerRole || turn.speakerRole === "unidentified");

export function groupVoices(turns) {
  const groups = new Map();
  for (const turn of turns) {
    if (!turn.speaker) continue;
    const key = voiceKey(turn);
    if (!groups.has(key))
      groups.set(key, { key, first: turn, count: 0, flagged: 0, open: 0 });
    const group = groups.get(key);
    group.count++;
    if (turn.uncertain || turn.overlap) group.flagged++;
    if (openRole(turn)) group.open++;
  }
  return [...groups.values()];
}

export function nameVoice(turns, key, speaker, role) {
  return turns.map((turn) => {
    if (voiceKey(turn) !== key) return turn;
    const previous =
      turn.speakerRole ??
      (turn.overlap || turn.uncertain
        ? "unidentified"
        : speakerRoleAtReview(turn.speaker));
    return {
      ...turn,
      speaker: speaker.trim(),
      speakerRole: role && openRole(turn) ? role : previous,
    };
  });
}

// The operator chooses both the playback time and the exact text boundary.
// Do not guess word-level timings or attribute the second voice to the first.
export function splitTurn(turns, index, at, cursor) {
  const turn = turns[index];
  if (!turn || !(at > turn.start && at < turn.end) || !Number.isInteger(cursor))
    return null;
  const before = turn.text.slice(0, cursor).trim();
  const after = turn.text.slice(cursor).trim();
  if (!before || !after || /[\uD800-\uDBFF]$/.test(before)) return null;
  const first = { ...turn, end: at, text: before };
  delete first.rawText;
  const second = { start: at, end: turn.end, speaker: "", text: after };
  if (turn.overlap) second.overlap = true;
  if (turn.uncertain) second.uncertain = true;
  const next = [...turns];
  next.splice(index, 1, first, second);
  return next.sort((a, b) => a.start - b.start || a.end - b.end);
}
