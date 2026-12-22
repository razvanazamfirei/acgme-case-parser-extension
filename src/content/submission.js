// Read the same server-backed recent-case list used by ACGME's Last 5 Cases panel.
// A new matching row is evidence of a save; navigation alone is not.
const RECORD_TAGS = new Set([
  "TABLE",
  "THEAD",
  "TBODY",
  "TFOOT",
  "TR",
  "TD",
  "TH",
  "A",
  "CAPTION",
  "COL",
  "COLGROUP",
]);

function residentId(option) {
  const value = Number(option.value);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function selectedResidents() {
  const options = [...document.querySelectorAll("#Residents option")];
  const idsOf = (selectedOnly) =>
    options.flatMap((option) => {
      if (selectedOnly && !option.selected) return [];
      const id = residentId(option);
      return id == null ? [] : [id];
    });
  const selected = idsOf(true);
  const ids = selected.length > 0 ? selected : idsOf(false);
  return { ids, confirmable: ids.length === 1 };
}

function recordLink(href) {
  if (!href) return null;
  let url;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (
    url.origin !== location.origin ||
    !url.pathname.startsWith("/ads/CaseLogs/")
  )
    return null;
  return `${url.pathname}${url.search}`;
}

function parseRecentRows(html) {
  // A login or error document must never become an empty baseline.
  if (/<(?:html|form|script)\b/i.test(html)) {
    throw new Error("Unexpected response from the ACGME recent-case list.");
  }
  const doc = new DOMParser().parseFromString(
    `<table>${html}</table>`,
    "text/html",
  );
  if (
    [...doc.body.querySelectorAll("*")].some(
      (el) => !RECORD_TAGS.has(el.tagName),
    )
  ) {
    throw new Error("Unexpected response from the ACGME recent-case list.");
  }
  const rows = [...doc.querySelectorAll("tr")];
  if (html.trim() && rows.length === 0) {
    throw new Error("Unexpected response from the ACGME recent-case list.");
  }
  return rows
    .filter((row) => row.cells.length >= 3)
    .map((row) => {
      // Use record links, not the Created label: relative timestamps can change without a new save.
      const links = [...row.querySelectorAll("a[href]")]
        .map((anchor) => recordLink(anchor.getAttribute("href")))
        .filter(Boolean)
        .sort();
      if (links.length === 0)
        throw new Error("Recent cases have no verifiable record links.");
      return {
        caseId: row.cells[1].textContent.trim(),
        date: row.cells[2].textContent.trim(),
        key: JSON.stringify(links),
      };
    });
}

export async function getRecentCases() {
  const endpoint = document.getElementById("UrlGetLastFive")?.value;
  const residents = selectedResidents();
  if (residents.ids.length === 0) {
    throw new Error("The ACGME recent-case list is unavailable.");
  }
  // A program-wide list can show another resident's matching case. Do not
  // treat that as proof this case was saved.
  if (!residents.confirmable) return { cases: [], confirmable: false };

  const url = new URL(endpoint || "", location.href);
  if (
    !endpoint ||
    url.origin !== location.origin ||
    url.pathname !== "/ads/CaseLogs/CaseEntry/GetLastFive"
  ) {
    throw new Error("The ACGME recent-case list is unavailable.");
  }

  const response = await fetch(url.href, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      residentProgramDetailId: residents.ids,
      patientIdDisplayName:
        document.getElementById("PatientIdDisplayName")?.value || "Case ID",
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || response.redirected) {
    throw new Error("Could not read the ACGME recent-case list.");
  }
  return { cases: parseRecentRows(await response.text()), confirmable: true };
}
