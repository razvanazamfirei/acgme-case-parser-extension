// Match whole labels only. A procedure note is not a technique selection.
export function normalizeTechnique(value) {
  if (!value) return value;
  const label = value.replace(/^GA\s*;\s*/i, "");
  const prefix = label === value ? "" : "GA; ";
  if (/^(?:CSE|combined spinal[ –-]epidural)$/i.test(label))
    return `${prefix}CSE`;
  if (/^(?:DPE|dural[ –-]puncture[ –-]epidural(?:\s*\(DPE\))?)$/i.test(label))
    return `${prefix}Epidural`;
  if (prefix && /^epidural$/i.test(label)) return "GA; Epidural";
  return value;
}

export function anesthesiaTechniques(value) {
  const anesthesia = normalizeTechnique(value);
  if (anesthesia === "CSE") return ["Spinal", "Epidural"];
  if (anesthesia === "GA; CSE") return ["GA", "Spinal", "Epidural"];
  if (anesthesia === "GA; Epidural") return ["GA", "Epidural"];
  return [anesthesia];
}
