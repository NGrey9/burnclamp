import type { DlpMatch, DlpResult } from "./types.ts";

export interface DlpOptions {
  readonly redactEmails?: boolean;
  readonly redactPaymentCards?: boolean;
  readonly redactIbans?: boolean;
}

/** ISO 13616 country IBAN lengths (major EU/EEA/UK/CH jurisdictions). */
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18,
  EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28,
  IE: 22, IT: 27, LT: 20, LU: 20, LV: 21, MT: 31, NL: 18, NO: 15,
  PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24,
};

/** Standard Luhn checksum validation for payment card PANs (13-19 digits, known major IIN prefixes). */
export function isValidLuhnCard(raw: string): boolean {
  const digits = raw.replace(/[\s-]/g, "");
  if (digits.length < 13 || digits.length > 19 || !/^\d+$/.test(digits)) {
    return false;
  }
  // Known IIN prefix guard to avoid false positives on timestamps/IDs (Visa 4, MC 51-55/2221-2720, Amex 34/37, Discover 6011/65)
  const first = digits[0]!;
  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));
  const knownPrefix =
    first === "4" ||
    (two >= 51 && two <= 55) ||
    (four >= 2221 && four <= 2720) ||
    two === 34 ||
    two === 37 ||
    four === 6011 ||
    two === 65;
  if (!knownPrefix) return false;

  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** ISO 13616 MOD-97 === 1 validation for IBAN bank accounts. */
export function isValidIban(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "").toUpperCase();
  if (compact.length < 15 || compact.length > 34) return false;
  const cc = compact.slice(0, 2);
  const expectedLen = IBAN_LENGTHS[cc];
  if (!expectedLen || compact.length !== expectedLen) return false;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false;

  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else {
      const val = code - 55; // A=10 .. Z=35
      remainder = (remainder * 100 + val) % 97;
    }
  }
  return remainder === 1;
}

function isValidJwt(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const headerJson = Buffer.from(parts[0]!, "base64url").toString("utf8");
    const parsed = JSON.parse(headerJson) as Record<string, unknown>;
    return typeof parsed === "object" && parsed !== null && typeof parsed["alg"] === "string";
  } catch {
    return false;
  }
}

function maskPreview(secret: string): string {
  if (secret.length <= 8) return "***";
  return `${secret.slice(0, 4)}…${secret.slice(-2)}`;
}

interface RuleSpec {
  readonly category: DlpMatch["category"];
  readonly marker: string;
  readonly regex: RegExp;
  readonly validate?: (match: string) => boolean;
}

/**
 * Bounded, linear-time patterns (no nested quantifiers -> zero ReDoS risk).
 */
const CORE_RULES: readonly RuleSpec[] = [
  {
    category: "PRIVATE_KEY",
    marker: "[REDACTED:PRIVATE_KEY]",
    regex: /-----BEGIN [A-Z0-9 ]{1,32}PRIVATE KEY-----[\s\S]{16,8192}?-----END [A-Z0-9 ]{1,32}PRIVATE KEY-----/g,
  },
  {
    category: "ANTHROPIC_KEY",
    marker: "[REDACTED:ANTHROPIC_KEY]",
    regex: /\bsk-ant-[A-Za-z0-9_-]{20,140}\b/g,
  },
  {
    category: "OPENAI_KEY",
    marker: "[REDACTED:OPENAI_KEY]",
    regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,160}\b/g,
  },
  {
    category: "STRIPE_KEY",
    marker: "[REDACTED:STRIPE_KEY]",
    regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,99}\b/g,
  },
  {
    category: "GITHUB_TOKEN",
    marker: "[REDACTED:GITHUB_TOKEN]",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,80}|github_pat_[A-Za-z0-9_]{20,120})\b/g,
  },
  {
    category: "AWS_ACCESS_KEY",
    marker: "[REDACTED:AWS_KEY]",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    category: "SLACK_TOKEN",
    marker: "[REDACTED:SLACK_TOKEN]",
    regex: /\bxox[baprs]-[A-Za-z0-9-]{16,100}\b/g,
  },
  {
    category: "DB_URI",
    marker: "[REDACTED:DB_URI]",
    regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp|mssql):\/\/[^\s"'`<>]{3,64}:[^\s"'`<>@]{3,128}@[^\s"'`<>]{3,160}/gi,
  },
  {
    category: "JWT",
    marker: "[REDACTED:JWT]",
    regex: /\beyJ[A-Za-z0-9_-]{8,128}\.eyJ[A-Za-z0-9_-]{8,512}\.[A-Za-z0-9_-]{12,256}\b/g,
    validate: isValidJwt,
  },
  {
    category: "AUTH_HEADER",
    marker: "Authorization: [REDACTED:AUTH_HEADER]",
    regex: /\bAuthorization\s*:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,256}/gi,
  },
];

const PAYMENT_CARD_RULE: RuleSpec = {
  category: "PAYMENT_CARD",
  marker: "[REDACTED:PAYMENT_CARD]",
  regex: /\b(?:\d[ -]?){13,19}\b/g,
  validate: isValidLuhnCard,
};

const IBAN_RULE: RuleSpec = {
  category: "IBAN",
  marker: "[REDACTED:IBAN]",
  regex: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g,
  validate: isValidIban,
};

const EMAIL_RULE: RuleSpec = {
  category: "EMAIL",
  marker: "[REDACTED:EMAIL]",
  regex: /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,16}\b/g,
  validate: (m) => !m.toLowerCase().endsWith("@example.com") && !m.toLowerCase().endsWith("@example.org"),
};

export function redactText(input: string, options: DlpOptions = {}): DlpResult {
  const { redactEmails = true, redactPaymentCards = true, redactIbans = true } = options;
  const rules: RuleSpec[] = [...CORE_RULES];
  if (redactPaymentCards) rules.push(PAYMENT_CARD_RULE);
  if (redactIbans) rules.push(IBAN_RULE);
  if (redactEmails) rules.push(EMAIL_RULE);

  let current = input;
  const findings: DlpMatch[] = [];

  for (const rule of rules) {
    const re = new RegExp(rule.regex.source, rule.regex.flags);
    current = current.replace(re, (matched, offset: number) => {
      if (rule.validate && !rule.validate(matched)) {
        return matched;
      }
      findings.push({
        category: rule.category,
        preview: maskPreview(matched),
        index: offset,
      });
      return rule.marker;
    });
  }

  return {
    redacted: current,
    findings,
    clean: findings.length === 0,
  };
}

/** Verifies zero residual secrets/PII remain after redaction. */
export function verifyZeroLeak(text: string, options: DlpOptions = {}): boolean {
  return redactText(text, options).clean;
}
