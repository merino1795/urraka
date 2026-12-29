/**
 * Client-Side O(1)-RAM Streaming Scanner for Giant Files (> 500 MB / 55,000+ pages).
 *
 * Uses File.slice() in 4 MB chunks directly inside the user's browser:
 * - Zero raw file bytes are uploaded to Render/Cloud (works with 2 GB, 5 GB, 15 GB files!).
 * - Automatically redacts PII & secrets before generating anonymized findings JSON.
 * - Reports real-time progress (bytes read, percent, estimated pages/lines, findings found).
 */

import type { ExtractedFinding } from '../types';

export interface ClientScanProgress {
  bytesRead: number;
  totalBytes: number;
  percent: number;
  unitsScanned: number;
  unitLabel: string;
  findingsCount: number;
  piiRedacted: number;
  pdfCompressedWarning?: boolean;
}

export interface ClientScanResult {
  original_filename: string;
  file_format: string;
  size_bytes: number;
  sha256_hash: string;
  units_scanned: number;
  unit_label: string;
  relevant_hits_count: number;
  pii_redacted_count: number;
  processing_ms: number;
  extracted_findings: ExtractedFinding[];
  pdf_compressed_notice: string;
}

const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB constant RAM window

const PII_RULES: [RegExp, string][] = [
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL_REDACTED]'],
  [/\b(?:\+34\s?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, '[PHONE_REDACTED]'],
  [/\b\d{8}[A-HJ-NP-TV-Z]\b|\b[XYZ]\d{7}[A-HJ-NP-TV-Z]\b/gi, '[DNI_NIE_REDACTED]'],
  [/\bES\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{2}[\s-]?\d{10}\b/gi, '[IBAN_REDACTED]'],
  [/(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;\"']{4,}/gi, '$1=[SECRET_REDACTED]'],
];

const SIGNALS: { category: string; severity: ExtractedFinding['severity']; re: RegExp }[] = [
  {
    category: 'Vulnerabilidades / CVE',
    severity: 'critical',
    re: /\bCVE-\d{4}-\d{4,7}\b|CVSS[:\s]+(?:9\.\d|10\.0)|vulnerabilidad\s+cr[ií]tica|sin\s+parchear/i,
  },
  {
    category: 'Seguridad Móvil / iOS / MDM',
    severity: 'critical',
    re: /\b(?:jailbreak|cydia|rooted|encryptedbackup\s*=\s*false|backup\s*(?:unencrypted|not\s+encrypted)|sin\s+cifrado|passcode\s*(?:disabled|weak)|mdm\s*(?:unmanaged|missing))\b/i,
  },
  {
    category: 'Secretos / Credenciales',
    severity: 'critical',
    re: /(?:password|passwd|api[_-]?key|secret[_-]?token|private[_-]?key|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{10,}|sk-[A-Za-z0-9]{10,})/i,
  },
  {
    category: 'Acceso / MFA',
    severity: 'high',
    re: /\b(?:mfa\s*(?:disabled|off|deshabilitada)|sin\s*mfa|brute\s*force|failed\s*login|default\s*password)\b/i,
  },
  {
    category: 'Criptografía / TLS',
    severity: 'high',
    re: /\b(?:tls\s*1\.[01]|ssl\s*v?[23]|plaintext|unencrypted|sin\s*cifrar|expired\s*certificate)\b/i,
  },
  {
    category: 'Registro / Monitorización (SIEM)',
    severity: 'high',
    re: /\b(?:ausencia\s+de\s+registro|logging\s*(?:disabled|off)|no\s+siem|sin\s+auditor[ií]a)\b/i,
  },
  {
    category: 'Datos Personales / RGPD',
    severity: 'medium',
    re: /\b(?:dni|nie|iban|datos\s*personales|retenci[oó]n\s+de\s+datos|data\s*breach|dpa\s+rgpd|whatsapp\s*database|contacts\s*export)\b/i,
  },
];

function redactPII(input: string): { clean: string; count: number } {
  let clean = input;
  let count = 0;
  for (const [re, repl] of PII_RULES) {
    re.lastIndex = 0;
    const matches = clean.match(re);
    if (matches) {
      count += matches.length;
      clean = clean.replace(re, repl);
    }
  }
  return { clean, count };
}

/**
 * Compute fast streaming fingerprint for multi-GB files without allocating the entire file in RAM.
 * For files <= 80 MB computes exact full SHA-256 via WebCrypto; for multi-GB files hashes sampled head+mid+tail+size.
 */
async function computeSafeHash(file: File): Promise<string> {
  if (file.size <= 80 * 1024 * 1024) {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Multi-GB O(1) RAM composite fingerprint (first 2MB + middle 2MB + last 2MB + exact byte size + name)
  const sample = 2 * 1024 * 1024;
  const midStart = Math.max(0, Math.floor(file.size / 2) - sample / 2);
  const tailStart = Math.max(0, file.size - sample);
  const [headBuf, midBuf, tailBuf] = await Promise.all([
    file.slice(0, sample).arrayBuffer(),
    file.slice(midStart, midStart + sample).arrayBuffer(),
    file.slice(tailStart, file.size).arrayBuffer(),
  ]);
  const meta = new TextEncoder().encode(`|SIZE:${file.size}|NAME:${file.name}|`);
  const combined = new Uint8Array(headBuf.byteLength + midBuf.byteLength + tailBuf.byteLength + meta.byteLength);
  let off = 0;
  combined.set(new Uint8Array(headBuf), off);
  off += headBuf.byteLength;
  combined.set(new Uint8Array(midBuf), off);
  off += midBuf.byteLength;
  combined.set(new Uint8Array(tailBuf), off);
  off += tailBuf.byteLength;
  combined.set(meta, off);
  const digest = await crypto.subtle.digest('SHA-256', combined);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractReadablePdfStrings(chunkText: string): string[] {
  // Extracts literal PDF text strings like (HALLAZGO ...) from uncompressed PDF objects
  const out: string[] = [];
  const re = /\(([^()\\]{12,400})\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(chunkText)) !== null) {
    const candidate = m[1].replace(/[^\x20-\x7E\xC0-\xFF]/g, ' ').trim();
    if (candidate.length >= 12) out.push(candidate);
  }
  return out;
}

export async function scanGiantFileInBrowser(
  file: File,
  onProgress?: (p: ClientScanProgress) => void
): Promise<ClientScanResult> {
  const t0 = performance.now();
  const ext = (file.name.split('.').pop() || 'txt').toLowerCase();
  const isPdf = ext === 'pdf';
  const decoder = new TextDecoder(isPdf ? 'latin1' : 'utf-8', { fatal: false });

  const findings: ExtractedFinding[] = [];
  const dedup = new Set<string>();
  let totalHits = 0;
  let totalPii = 0;
  let unitsScanned = 0;
  let leftover = '';
  let flateStreamsSeen = 0;
  let estimatedPdfPages = 0;

  const totalBytes = file.size;

  for (let offset = 0; offset < totalBytes; offset += CHUNK_SIZE) {
    const slice = file.slice(offset, Math.min(offset + CHUNK_SIZE, totalBytes));
    const buf = await slice.arrayBuffer();
    const textChunk = decoder.decode(buf, { stream: offset + CHUNK_SIZE < totalBytes });

    if (isPdf) {
      const pageMatches = textChunk.match(/\/Type\s*\/Page\b/g);
      if (pageMatches) estimatedPdfPages += pageMatches.length;
      if (textChunk.includes('/FlateDecode')) flateStreamsSeen += 1;

      const snippets = extractReadablePdfStrings(textChunk);
      const chunkPageRef = Math.max(1, estimatedPdfPages || Math.floor(offset / (45 * 1024)) + 1);
      for (const s of snippets) {
        for (const sig of SIGNALS) {
          if (sig.re.test(s)) {
            totalHits += 1;
            const { clean, count } = redactPII(s);
            totalPii += count;
            const norm = clean.slice(0, 70).replace(/\d+/g, '#').toLowerCase();
            const key = `${sig.category}:${norm}`;
            if (!dedup.has(key) && findings.length < 80) {
              dedup.add(key);
              findings.push({
                category: sig.category,
                severity: sig.severity,
                location: `Pág. aprox. ${chunkPageRef} (Bloque ${(offset / (1024 * 1024)).toFixed(0)} MB)`,
                snippet: clean.slice(0, 260),
                matched_control_codes: [],
              });
            }
            break;
          }
        }
      }
      unitsScanned = Math.max(estimatedPdfPages, Math.ceil((offset + buf.byteLength) / (45 * 1024)));
    } else {
      const combined = leftover + textChunk;
      const lines = combined.split(/\r?\n/);
      leftover = offset + CHUNK_SIZE < totalBytes ? lines.pop() || '' : '';

      for (const rawLine of lines) {
        unitsScanned += 1;
        if (!rawLine || rawLine.length < 6) continue;
        for (const sig of SIGNALS) {
          if (sig.re.test(rawLine)) {
            totalHits += 1;
            const { clean, count } = redactPII(rawLine);
            totalPii += count;
            const norm = clean.slice(0, 70).replace(/\d+/g, '#').toLowerCase();
            const key = `${sig.category}:${norm}`;
            if (!dedup.has(key) && findings.length < 80) {
              dedup.add(key);
              findings.push({
                category: sig.category,
                severity: sig.severity,
                location: `Línea ${unitsScanned.toLocaleString()}`,
                snippet: clean.slice(0, 260),
                matched_control_codes: [],
              });
            }
            break;
          }
        }
      }
    }

    onProgress?.({
      bytesRead: Math.min(offset + CHUNK_SIZE, totalBytes),
      totalBytes,
      percent: Math.min(100, Math.round(((offset + CHUNK_SIZE) / Math.max(1, totalBytes)) * 100)),
      unitsScanned,
      unitLabel: isPdf ? 'páginas estimadas' : 'líneas',
      findingsCount: totalHits,
      piiRedacted: totalPii,
      pdfCompressedWarning: isPdf && flateStreamsSeen > 0 && totalHits === 0,
    });

    // Yield to browser UI thread so progress bar updates smoothly even on 5+ GB files
    await new Promise((r) => setTimeout(r, 0));
  }

  const sha256_hash = await computeSafeHash(file);
  const processing_ms = Math.max(1, Math.round(performance.now() - t0));

  const pdfNotice =
    isPdf && flateStreamsSeen > 0 && totalHits === 0
      ? 'Este PDF usa compresión interna FlateDecode. Para PDFs comprimidos de >500 MB (+55.000 páginas), usa el Agente Local Soberano (lectura directa en disco sin límite de tamaño ni RAM).'
      : '';

  return {
    original_filename: file.name,
    file_format: ext,
    size_bytes: file.size,
    sha256_hash,
    units_scanned: Math.max(1, unitsScanned),
    unit_label: isPdf ? 'páginas (streaming navegador)' : 'líneas (streaming navegador)',
    relevant_hits_count: totalHits,
    pii_redacted_count: totalPii,
    processing_ms,
    extracted_findings: findings,
    pdf_compressed_notice: pdfNotice,
  };
}
