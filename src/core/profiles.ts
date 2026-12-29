import type { BurnClampPolicy, ProfileName } from "./types.ts";

export const PRESET_PROFILES: Readonly<Record<ProfileName, BurnClampPolicy>> = {
  solo: {
    schemaVersion: "1.0.0",
    profile: "solo",
    projectTag: "indie-app",
    currency: "USD",
    eurRateBps: 9200,
    budgets: {
      maxSessionUsd: "5.00",
      maxDailyUsd: "25.00",
      maxMonthlyUsd: "120.00",
      warnAtPercent: 75,
    },
    mcpXray: {
      maxServerTokens: 4500,
      maxTotalToolTokens: 15000,
      maxSingleToolTokens: 350,
      allowedServers: [],
      blockedServers: [],
    },
    loopFuse: {
      maxIdenticalToolCalls: 4,
      windowSeconds: 60,
      maxTotalToolCallsPerSession: 80,
      cacheTtlSeconds: 300,
      minContextTokensForCacheWarn: 5000,
    },
    dlp: {
      enabled: true,
      tripOnSecretLeak: false,
      redactEmails: false,
      redactPaymentCards: true,
      redactIbans: true,
    },
  },
  agency: {
    schemaVersion: "1.0.0",
    profile: "agency",
    projectTag: "client-portal",
    clientTag: "client-acme",
    currency: "USD",
    eurRateBps: 9200,
    budgets: {
      maxSessionUsd: "10.00",
      maxDailyUsd: "40.00",
      maxMonthlyUsd: "250.00",
      warnAtPercent: 70,
    },
    mcpXray: {
      maxServerTokens: 6000,
      maxTotalToolTokens: 18000,
      maxSingleToolTokens: 400,
      allowedServers: ["postgres-readonly", "fetch"],
      blockedServers: ["filesystem"],
    },
    loopFuse: {
      maxIdenticalToolCalls: 4,
      windowSeconds: 60,
      maxTotalToolCallsPerSession: 100,
      cacheTtlSeconds: 300,
      minContextTokensForCacheWarn: 6000,
    },
    dlp: {
      enabled: true,
      tripOnSecretLeak: true,
      redactEmails: true,
      redactPaymentCards: true,
      redactIbans: true,
    },
  },
  compliance: {
    schemaVersion: "1.0.0",
    profile: "compliance",
    projectTag: "eu-core-platform",
    clientTag: "eu-regulated-org",
    currency: "EUR",
    eurRateBps: 9200,
    budgets: {
      maxSessionUsd: "15.00",
      maxDailyUsd: "75.00",
      maxMonthlyUsd: "600.00",
      warnAtPercent: 80,
    },
    mcpXray: {
      maxServerTokens: 5000,
      maxTotalToolTokens: 12000,
      maxSingleToolTokens: 350,
      allowedServers: ["dataexit-eu-act", "craguard"],
      blockedServers: ["firecrawl", "slack"],
    },
    loopFuse: {
      maxIdenticalToolCalls: 3,
      windowSeconds: 60,
      maxTotalToolCallsPerSession: 60,
      cacheTtlSeconds: 300,
      minContextTokensForCacheWarn: 5000,
    },
    dlp: {
      enabled: true,
      tripOnSecretLeak: true,
      redactEmails: true,
      redactPaymentCards: true,
      redactIbans: true,
    },
  },
  "ci-fleet": {
    schemaVersion: "1.0.0",
    profile: "ci-fleet",
    projectTag: "ci-autofix-runner",
    currency: "USD",
    eurRateBps: 9200,
    budgets: {
      maxSessionUsd: "2.00",
      maxDailyUsd: "15.00",
      maxMonthlyUsd: "150.00",
      warnAtPercent: 75,
    },
    mcpXray: {
      maxServerTokens: 3000,
      maxTotalToolTokens: 8000,
      maxSingleToolTokens: 300,
      allowedServers: [],
      blockedServers: ["notion", "slack", "figma", "firecrawl"],
    },
    loopFuse: {
      maxIdenticalToolCalls: 3,
      windowSeconds: 60,
      maxTotalToolCallsPerSession: 40,
      cacheTtlSeconds: 300,
      minContextTokensForCacheWarn: 4000,
    },
    dlp: {
      enabled: true,
      tripOnSecretLeak: true,
      redactEmails: true,
      redactPaymentCards: true,
      redactIbans: true,
    },
  },
};

export function getPresetProfile(name: string): BurnClampPolicy {
  const key = name.trim().toLowerCase() as ProfileName;
  const preset = PRESET_PROFILES[key];
  if (!preset) {
    throw new Error(`Unknown profile "${name}". Expected one of: solo, agency, compliance, ci-fleet`);
  }
  return structuredClone(preset);
}
