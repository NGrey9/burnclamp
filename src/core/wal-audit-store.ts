import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { AuditChainEntry, ChainVerificationResult } from "./types.ts";

export const GENESIS_HASH = "0".repeat(64);

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and formats RFC 4180 CSV fields safely.
 * Any value whose first non-space character (or leading char) is =, +, -, @, \t, \r, or \n
 * is prefixed with a single quote so Excel/LibreOffice/Google Sheets never execute formulas.
 */
export function sanitizeCsvCell(raw: string | number | bigint | null | undefined): string {
  const str = raw === null || raw === undefined ? "" : String(raw);
  const needsFormulaGuard = /^[=+\-@\t\r\n]|^\s+[=+\-@]/.test(str);
  const guarded = needsFormulaGuard ? `'${str}` : str;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function computeAuditHash(fields: {
  seq: number;
  prevHash: string;
  timestamp: string;
  eventType: string;
  sessionId: string;
  projectTag: string;
  clientTag: string;
  model: string;
  totalMicroUsd: string;
  verdict: string;
  payloadJson: string;
}): string {
  const canonical = JSON.stringify([
    fields.seq,
    fields.prevHash,
    fields.timestamp,
    fields.eventType,
    fields.sessionId,
    fields.projectTag,
    fields.clientTag,
    fields.model,
    fields.totalMicroUsd,
    fields.verdict,
    fields.payloadJson,
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export interface AppendAuditInput {
  readonly timestamp: string;
  readonly eventType: string;
  readonly sessionId: string;
  readonly projectTag: string;
  readonly clientTag?: string;
  readonly model: string;
  readonly totalMicroUsd: bigint;
  readonly verdict: string;
  readonly payload: Record<string, unknown>;
}

/**
 * Local-first tamper-evident SQLite WAL audit ledger using Node 24 built-in `node:sqlite`.
 * Every append runs inside `BEGIN IMMEDIATE` and chains SHA-256 hashes from genesis.
 */
export class WalAuditStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS audit_chain (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        event_type TEXT NOT NULL,
        session_id TEXT NOT NULL,
        project_tag TEXT NOT NULL,
        client_tag TEXT NOT NULL,
        model TEXT NOT NULL,
        total_micro_usd TEXT NOT NULL,
        verdict TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        entry_hash TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_chain_project ON audit_chain(project_tag, timestamp);
      CREATE INDEX IF NOT EXISTS idx_audit_chain_client ON audit_chain(client_tag, timestamp);
    `);
  }

  append(input: AppendAuditInput): AuditChainEntry {
    const clientTag = input.clientTag ?? "internal";
    const totalMicroUsd = input.totalMicroUsd.toString();
    const payloadJson = JSON.stringify(input.payload);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const last = this.db
        .prepare("SELECT seq, entry_hash FROM audit_chain ORDER BY seq DESC LIMIT 1")
        .get() as { seq: number; entry_hash: string } | undefined;

      const nextSeq = last ? Number(last.seq) + 1 : 1;
      const prevHash = last ? last.entry_hash : GENESIS_HASH;
      const entryHash = computeAuditHash({
        seq: nextSeq,
        prevHash,
        timestamp: input.timestamp,
        eventType: input.eventType,
        sessionId: input.sessionId,
        projectTag: input.projectTag,
        clientTag,
        model: input.model,
        totalMicroUsd,
        verdict: input.verdict,
        payloadJson,
      });

      this.db
        .prepare(
          `INSERT INTO audit_chain (
            seq, timestamp, event_type, session_id, project_tag, client_tag,
            model, total_micro_usd, verdict, payload_json, prev_hash, entry_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          nextSeq,
          input.timestamp,
          input.eventType,
          input.sessionId,
          input.projectTag,
          clientTag,
          input.model,
          totalMicroUsd,
          input.verdict,
          payloadJson,
          prevHash,
          entryHash,
        );

      this.db.exec("COMMIT");
      return {
        seq: nextSeq,
        timestamp: input.timestamp,
        eventType: input.eventType,
        sessionId: input.sessionId,
        projectTag: input.projectTag,
        clientTag,
        model: input.model,
        totalMicroUsd,
        verdict: input.verdict,
        payloadJson,
        prevHash,
        entryHash,
      };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  listEntries(): AuditChainEntry[] {
    const rows = this.db
      .prepare(
        `SELECT seq, timestamp, event_type, session_id, project_tag, client_tag,
                model, total_micro_usd, verdict, payload_json, prev_hash, entry_hash
         FROM audit_chain ORDER BY seq ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      seq: Number(r["seq"]),
      timestamp: String(r["timestamp"]),
      eventType: String(r["event_type"]),
      sessionId: String(r["session_id"]),
      projectTag: String(r["project_tag"]),
      clientTag: String(r["client_tag"]),
      model: String(r["model"]),
      totalMicroUsd: String(r["total_micro_usd"]),
      verdict: String(r["verdict"]),
      payloadJson: String(r["payload_json"]),
      prevHash: String(r["prev_hash"]),
      entryHash: String(r["entry_hash"]),
    }));
  }

  getTotalMicroUsd(): bigint {
    let total = 0n;
    for (const row of this.listEntries()) {
      total += BigInt(row.totalMicroUsd);
    }
    return total;
  }

  verifyAuditChain(): ChainVerificationResult {
    const entries = this.listEntries();
    let expectedPrev = GENESIS_HASH;
    let expectedSeq = 1;

    for (const entry of entries) {
      if (entry.seq !== expectedSeq) {
        return {
          valid: false,
          entriesChecked: expectedSeq - 1,
          brokenAtSeq: entry.seq,
          reason: `Sequence gap/reorder detected: expected seq ${expectedSeq}, found ${entry.seq}`,
        };
      }
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          entriesChecked: expectedSeq - 1,
          brokenAtSeq: entry.seq,
          reason: `prev_hash mismatch at seq ${entry.seq}`,
        };
      }
      const recomputed = computeAuditHash({
        seq: entry.seq,
        prevHash: entry.prevHash,
        timestamp: entry.timestamp,
        eventType: entry.eventType,
        sessionId: entry.sessionId,
        projectTag: entry.projectTag,
        clientTag: entry.clientTag,
        model: entry.model,
        totalMicroUsd: entry.totalMicroUsd,
        verdict: entry.verdict,
        payloadJson: entry.payloadJson,
      });
      if (recomputed !== entry.entryHash) {
        return {
          valid: false,
          entriesChecked: expectedSeq - 1,
          brokenAtSeq: entry.seq,
          reason: `SHA-256 tamper detected at seq ${entry.seq}`,
        };
      }
      expectedPrev = entry.entryHash;
      expectedSeq += 1;
    }

    return {
      valid: true,
      entriesChecked: entries.length,
      brokenAtSeq: null,
      reason: entries.length === 0 ? "Empty ledger (valid genesis)" : `All ${entries.length} SHA-256 chain entries verified intact`,
    };
  }

  exportCsv(): string {
    const header = [
      "seq",
      "timestamp",
      "event_type",
      "session_id",
      "project_tag",
      "client_tag",
      "model",
      "total_micro_usd",
      "verdict",
      "entry_hash",
    ].join(",");

    const lines = this.listEntries().map((e) =>
      [
        sanitizeCsvCell(e.seq),
        sanitizeCsvCell(e.timestamp),
        sanitizeCsvCell(e.eventType),
        sanitizeCsvCell(e.sessionId),
        sanitizeCsvCell(e.projectTag),
        sanitizeCsvCell(e.clientTag),
        sanitizeCsvCell(e.model),
        sanitizeCsvCell(e.totalMicroUsd),
        sanitizeCsvCell(e.verdict),
        sanitizeCsvCell(e.entryHash),
      ].join(","),
    );
    return [header, ...lines].join("\r\n") + "\r\n";
  }

  close(): void {
    this.db.close();
  }
}
