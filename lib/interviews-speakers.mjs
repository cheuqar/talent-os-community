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
