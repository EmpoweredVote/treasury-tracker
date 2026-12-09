#!/bin/sh
# Paced, resumable, READ-ONLY fetcher for Nebraska APA audit PDFs.
#
# ⚠⚠ THE DELAY IS THE WHOLE POINT. auditors.nebraska.gov refuses rapid
# sequential requests at the CONNECTION level — 13 of 14 came back HTTP 000
# (curl could not connect), NOT 404. An unpaced fetcher therefore measures the
# rate limiter rather than the corpus and reports live documents as missing.
# That cost one wrong measurement already ("0 of 14 machine-readable", pure
# artefact). At a 4-second delay, 84 of 84 probe requests returned HTTP 200.
#
# ⚠ curl, not node. `auditors.nebraska.gov` fingerprint-refuses a node fetch
# (auto-memory reference_source_url_gate). The nebraska.gov QUERY host is fine
# with fetch; this PDF host is not.
#
# Resumable: a file already on disk is never re-requested. Each attempt appends
# one row to fetch-log.tsv with the HTTP code recorded SEPARATELY from any
# verdict, so a connection failure stays distinguishable from a dead document.
#
# Nothing here writes to the database.
#
# Usage:  sh scripts/fetchNeAuditPdfs.sh <doc-list.tsv> <dest-dir> [delay]
#         doc-list.tsv columns: name<TAB>fy<TAB>url  (header row skipped)

set -u

LIST="${1:?usage: fetchNeAuditPdfs.sh <doc-list.tsv> <dest-dir> [delay]}"
DIR="${2:?usage: fetchNeAuditPdfs.sh <doc-list.tsv> <dest-dir> [delay]}"
DELAY="${3:-4}"
LOG="$DIR/fetch-log.tsv"

mkdir -p "$DIR"
[ -f "$LOG" ] || printf 'name\tfy\tcode\tbytes\tfile\turl\n' > "$LOG"

total=$(( $(wc -l < "$LIST") - 1 ))
i=0
fetched=0
skipped=0
failed=0

# Skip the header row.
tail -n +2 "$LIST" | while IFS="$(printf '\t')" read -r name fy url; do
  [ -z "${url:-}" ] && continue
  i=$((i + 1))
  f="$DIR/$(basename "$url")"

  if [ -s "$f" ]; then
    skipped=$((skipped + 1))
    echo "[$i/$total] cached   $(basename "$f")"
    continue
  fi

  code=$(curl -s -L --max-time 180 "$url" -o "$f" -w '%{http_code}')
  bytes=$(wc -c < "$f" 2>/dev/null | tr -d ' ')
  [ -z "$bytes" ] && bytes=0

  # A non-200, or a body too small to be a PDF, is a FAILED FETCH — not a
  # dead document. Remove the stub so a re-run retries it.
  if [ "$code" != "200" ] || [ "$bytes" -lt 1000 ]; then
    rm -f "$f"
    failed=$((failed + 1))
    echo "[$i/$total] FAIL $code $(basename "$url") bytes=$bytes"
  else
    fetched=$((fetched + 1))
    echo "[$i/$total] ok       $(basename "$f") bytes=$bytes"
  fi

  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$name" "$fy" "$code" "$bytes" "$f" "$url" >> "$LOG"
  sleep "$DELAY"
done

echo "--- done. log: $LOG ---"
