// What the notch search shows before anything is typed: the last few things searched for and the
// results opened most often. Only results that can be opened again later are kept (apps, files,
// Islet's commands and tools); clipboard items, notes and snippets are left out, their text is private
// and their ids are just positions in a list that changes.
const KEEP = new Set(["app", "file", "command", "tool"]);
const MAX_QUERIES = 5, MAX_PICKS = 40;

function empty() { return { queries: [], picks: [] }; }

function valid(memory) {
  if (!memory || typeof memory !== "object") return empty();
  const queries = Array.isArray(memory.queries) ? memory.queries.filter(q => typeof q === "string" && q.trim()).slice(0, MAX_QUERIES) : [];
  const picks = Array.isArray(memory.picks)
    ? memory.picks.filter(p => p && typeof p.id === "string" && KEEP.has(p.result?.kind) && Number.isFinite(p.count) && Number.isFinite(p.at)).slice(0, MAX_PICKS)
    : [];
  return { queries, picks };
}

// a result was opened: the query that found it goes to the top of the recent list, the result counts once more
function record(memory, query, result, now = Date.now()) {
  const m = valid(memory);
  const q = typeof query === "string" ? query.trim() : "";
  if (q) m.queries = [q, ...m.queries.filter(old => old.toLocaleLowerCase("tr-TR") !== q.toLocaleLowerCase("tr-TR"))].slice(0, MAX_QUERIES);
  if (result && typeof result.id === "string" && KEEP.has(result.kind)) {
    const old = m.picks.find(p => p.id === result.id);
    const pick = { id: result.id, result, count: (old?.count || 0) + 1, at: now };
    // the least used, longest unopened ones make room
    m.picks = [pick, ...m.picks.filter(p => p.id !== result.id)]
      .sort((a, b) => b.count - a.count || b.at - a.at)
      .slice(0, MAX_PICKS);
  }
  return m;
}

// the most opened first; a result opened lately wins a tie
function frequent(memory, limit = 5, usable = () => true) {
  return valid(memory).picks
    .filter(p => usable(p.result))
    .sort((a, b) => b.count - a.count || b.at - a.at)
    .slice(0, limit)
    .map(p => p.result);
}

module.exports = { empty, valid, record, frequent, MAX_QUERIES };
