import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Artifact, Id, Verification } from "../../contracts/src/index.ts";

export interface ArtifactStore {
  create(artifact: Artifact): Artifact;
  get(id: Id): Artifact | undefined;
  list(issueId?: Id): readonly Artifact[];
}

export interface VerificationStore {
  create(verification: Verification): Verification;
  get(id: Id): Verification | undefined;
  list(issueId?: Id): readonly Verification[];
}

interface ArtifactSnapshot { version: 1; artifacts: Artifact[] }
interface VerificationSnapshot { version: 1; verifications: Verification[] }

export class JsonFileArtifactStore implements ArtifactStore {
  private readonly items = new Map<Id, Artifact>();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as ArtifactSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.artifacts)) throw new Error(`Unsupported Artifact snapshot: ${filePath}`);
    for (const artifact of snapshot.artifacts) this.items.set(artifact.id, cloneArtifact(artifact));
  }

  create(artifact: Artifact): Artifact {
    const existing = this.items.get(artifact.id);
    if (existing) return cloneArtifact(existing);
    this.items.set(artifact.id, cloneArtifact(artifact));
    this.persist();
    return cloneArtifact(artifact);
  }

  get(id: Id): Artifact | undefined {
    const artifact = this.items.get(id);
    return artifact ? cloneArtifact(artifact) : undefined;
  }

  list(issueId?: Id): readonly Artifact[] {
    return [...this.items.values()].filter((artifact) => !issueId || artifact.sourceIssueId === issueId).map(cloneArtifact);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, artifacts: [...this.items.values()] });
  }
}

export class JsonFileVerificationStore implements VerificationStore {
  private readonly items = new Map<Id, Verification>();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as VerificationSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.verifications)) throw new Error(`Unsupported Verification snapshot: ${filePath}`);
    for (const verification of snapshot.verifications) this.items.set(verification.id, cloneVerification(verification));
  }

  create(verification: Verification): Verification {
    const existing = this.items.get(verification.id);
    if (existing) return cloneVerification(existing);
    this.items.set(verification.id, cloneVerification(verification));
    this.persist();
    return cloneVerification(verification);
  }

  get(id: Id): Verification | undefined {
    const verification = this.items.get(id);
    return verification ? cloneVerification(verification) : undefined;
  }

  list(issueId?: Id): readonly Verification[] {
    return [...this.items.values()].filter((verification) => !issueId || verification.issueId === issueId).map(cloneVerification);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, verifications: [...this.items.values()] });
  }
}

function cloneArtifact(artifact: Artifact): Artifact {
  return { ...artifact, metadata: artifact.metadata ? { ...artifact.metadata } : undefined };
}

function cloneVerification(verification: Verification): Verification {
  return { ...verification, evidenceIds: [...verification.evidenceIds] };
}

function writeAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(value, null, 2), "utf8");
  renameSync(temporaryPath, filePath);
}
