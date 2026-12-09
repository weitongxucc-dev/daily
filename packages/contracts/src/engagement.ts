import type { Id, ISODateTime } from './index.ts';

interface WorkspaceRecord {
  id: Id;
  workspaceId: Id;
}

type Timestamped = { createdAt: ISODateTime; updatedAt: ISODateTime };

export interface Engagement extends WorkspaceRecord, Timestamped {
  name: string;
  clientName: string;
  objective: string;
  scope: string;
  constraints: string[];
  status: 'active' | 'completed' | 'archived';
  initialRequest?: string;
  sourceIds?: Id[];
}

export type ProblemStatus = 'unverified' | 'in_observation' | 'resolved' | 'reopened';

export interface Revision<T> {
  actorId: Id;
  reason: string;
  occurredAt: ISODateTime;
  previous: T;
}

export interface ProblemDefinition {
  title: string;
  definition: string;
  impactScope: string;
  acceptanceCriteria: string[];
  evidenceIds: Id[];
  contradictingEvidenceIds: Id[];
}

export type ProblemResolutionBasis =
  | { kind: 'business_verification'; verificationId: Id }
  | { kind: 'client_confirmation'; feedbackId: Id };

export interface ProblemDecisionDetails {
  actorId: Id;
  reason: string;
}

export interface ProblemResolution extends ProblemDecisionDetails {
  scope: string;
  basis: ProblemResolutionBasis;
}

export type ProblemStatusRecord = { from: ProblemStatus; occurredAt: ISODateTime } & (
  | ({ to: 'in_observation' | 'reopened' } & ProblemDecisionDetails)
  | ({ to: 'resolved'; acceptanceCriteria: string[] } & ProblemResolution)
);

export interface Problem extends WorkspaceRecord, Timestamped, ProblemDefinition {
  engagementId: Id;
  status: ProblemStatus;
  decisionIds: Id[];
  solutionSpaceIds: Id[];
  revisionHistory: Revision<ProblemDefinition>[];
  statusHistory: ProblemStatusRecord[];
}

export type HypothesisReviewStatus = 'pending' | 'accepted' | 'edited' | 'rejected';

export type HypothesisReview =
  | { reviewStatus: 'pending' | 'accepted'; rejectionReason?: never; editedText?: never }
  | { reviewStatus: 'edited'; editedText: string; rejectionReason?: never }
  | { reviewStatus: 'rejected'; rejectionReason: string; editedText?: never };

export interface HypothesisContent {
  statement: string;
  followUpQuestion: string;
  supportingEvidenceIds: Id[];
  contradictingEvidenceIds: Id[];
  unknowns: string[];
}

export type Hypothesis = WorkspaceRecord & Timestamped & HypothesisContent & HypothesisReview & {
  engagementId: Id;
  problemId?: Id;
  revisionHistory: Revision<HypothesisContent & HypothesisReview>[];
};

export interface Decision extends WorkspaceRecord {
  engagementId: Id;
  problemIds: Id[];
  path: 'software' | 'process' | 'consulting' | 'defer';
  reason: string;
  confirmedBy: Id;
  evidenceIds: Id[];
  contextPackageId?: Id;
  createdAt: ISODateTime;
}

export interface SolutionSpace extends WorkspaceRecord, Timestamped {
  engagementId: Id;
  problemIds: Id[];
  name: string;
  objective: string;
  issueIds: Id[];
}

export interface VerificationSample {
  criteria: string;
  sampleSize: number;
  startedAt?: ISODateTime;
  endedAt?: ISODateTime;
}

export type BusinessVerificationResult = 'pending' | 'improved' | 'partial' | 'not_improved' | 'insufficient_data';

/** Each verification is a historical observation of a particular delivery. */
export interface BusinessVerification extends WorkspaceRecord {
  problemId: Id;
  baseline: VerificationSample;
  observation: VerificationSample;
  deliveryVersion?: string;
  artifactId?: Id;
  result: BusinessVerificationResult;
  evidenceIds: Id[];
  verifiedBy: Id;
  createdAt: ISODateTime;
}

/** Qualitative customer feedback is independent of measured verification. */
export interface ClientFeedback extends WorkspaceRecord {
  problemId: Id;
  sourcePerson: string;
  channel: string;
  quote: string;
  occurredAt: ISODateTime;
  sourceRef?: string;
}

export function isEngagement(value: unknown): value is Engagement {
  return isWorkspaceRecord(value) && hasTimestamps(value)
    && isText(value.name) && isText(value.clientName) && isText(value.objective) && isText(value.scope)
    && isTextList(value.constraints) && isOneOf(value.status, ['active', 'completed', 'archived'])
    && isOptional(value.initialRequest, isText) && isOptional(value.sourceIds, isTextList);
}

export function isProblem(value: unknown): value is Problem {
  return isWorkspaceRecord(value) && hasTimestamps(value) && isProblemDefinition(value)
    && isText(value.engagementId) && isProblemStatus(value.status)
    && isTextList(value.decisionIds) && isTextList(value.solutionSpaceIds)
    && isList(value.revisionHistory, (item) => isRevision(item, isProblemDefinition))
    && isList(value.statusHistory, isProblemStatusRecord);
}

export function isHypothesis(value: unknown): value is Hypothesis {
  return isWorkspaceRecord(value) && hasTimestamps(value) && isHypothesisContent(value)
    && isHypothesisReview(value) && isText(value.engagementId) && isOptional(value.problemId, isText)
    && isList(value.revisionHistory, (item) => isRevision(item, (previous) => isHypothesisContent(previous) && isHypothesisReview(previous)));
}

export function isDecision(value: unknown): value is Decision {
  return isWorkspaceRecord(value) && hasProblemLinks(value)
    && isOneOf(value.path, ['software', 'process', 'consulting', 'defer'])
    && isText(value.reason) && isText(value.confirmedBy) && isDate(value.createdAt)
    && isTextList(value.evidenceIds) && isOptional(value.contextPackageId, isText)
    && (value.evidenceIds.length > 0 || value.contextPackageId !== undefined);
}

export function isSolutionSpace(value: unknown): value is SolutionSpace {
  return isWorkspaceRecord(value) && hasProblemLinks(value) && hasTimestamps(value)
    && isText(value.name) && isText(value.objective) && isTextList(value.issueIds);
}

export function isBusinessVerification(value: unknown): value is BusinessVerification {
  return isWorkspaceRecord(value) && isText(value.problemId)
    && isVerificationSample(value.baseline) && isVerificationSample(value.observation)
    && isOptional(value.deliveryVersion, isText) && isOptional(value.artifactId, isText)
    && (value.deliveryVersion !== undefined || value.artifactId !== undefined)
    && isOneOf(value.result, ['pending', 'improved', 'partial', 'not_improved', 'insufficient_data'])
    && isTextList(value.evidenceIds) && isText(value.verifiedBy) && isDate(value.createdAt);
}

export function isClientFeedback(value: unknown): value is ClientFeedback {
  return isWorkspaceRecord(value) && isText(value.problemId)
    && isText(value.sourcePerson) && isText(value.channel) && isText(value.quote)
    && isDate(value.occurredAt) && isOptional(value.sourceRef, isText);
}

export function isProblemStatus(value: unknown): value is ProblemStatus {
  return isOneOf(value, ['unverified', 'in_observation', 'resolved', 'reopened']);
}

export function isHypothesisReview(value: unknown): value is HypothesisReview {
  if (!isRecord(value)) return false;
  if (value.reviewStatus === 'rejected') return isText(value.rejectionReason) && value.editedText === undefined;
  if (value.reviewStatus === 'edited') return isText(value.editedText) && value.rejectionReason === undefined;
  return isOneOf(value.reviewStatus, ['pending', 'accepted'])
    && value.rejectionReason === undefined && value.editedText === undefined;
}

function isProblemDefinition(value: unknown): boolean {
  return isRecord(value) && isText(value.title) && isText(value.definition) && isText(value.impactScope)
    && isTextList(value.acceptanceCriteria) && value.acceptanceCriteria.length > 0
    && isTextList(value.evidenceIds) && isTextList(value.contradictingEvidenceIds);
}

function isHypothesisContent(value: unknown): boolean {
  return isRecord(value) && isText(value.statement) && isText(value.followUpQuestion)
    && isTextList(value.supportingEvidenceIds) && isTextList(value.contradictingEvidenceIds) && isTextList(value.unknowns);
}

function isProblemStatusRecord(value: unknown): boolean {
  if (!isRecord(value) || !isProblemStatus(value.from) || !isDate(value.occurredAt) || !hasDecisionDetails(value)) return false;
  if (value.to === 'resolved') {
    return isText(value.scope) && isTextList(value.acceptanceCriteria) && value.acceptanceCriteria.length > 0
      && isRecord(value.basis) && (
        (value.basis.kind === 'business_verification' && isText(value.basis.verificationId))
        || (value.basis.kind === 'client_confirmation' && isText(value.basis.feedbackId))
      );
  }
  return value.to === 'in_observation' || value.to === 'reopened';
}

function isRevision(value: unknown, validatePrevious: (value: unknown) => boolean): boolean {
  return isRecord(value) && hasDecisionDetails(value) && isDate(value.occurredAt) && validatePrevious(value.previous);
}

function hasDecisionDetails(value: Record<string, unknown>): boolean {
  return isText(value.actorId) && isText(value.reason);
}

function isVerificationSample(value: unknown): boolean {
  return isRecord(value) && isText(value.criteria)
    && typeof value.sampleSize === 'number' && Number.isSafeInteger(value.sampleSize) && value.sampleSize >= 0
    && isOptional(value.startedAt, isDate) && isOptional(value.endedAt, isDate)
    && (!isDate(value.startedAt) || !isDate(value.endedAt) || Date.parse(value.startedAt) <= Date.parse(value.endedAt));
}

function isWorkspaceRecord(value: unknown): value is Record<string, unknown> & WorkspaceRecord {
  return isRecord(value) && isText(value.id) && isText(value.workspaceId);
}

function hasTimestamps(value: Record<string, unknown>): boolean {
  return isDate(value.createdAt) && isDate(value.updatedAt);
}

function hasProblemLinks(value: Record<string, unknown>): boolean {
  return isText(value.engagementId) && isTextList(value.problemIds) && value.problemIds.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isDate(value: unknown): value is ISODateTime {
  return isText(value) && Number.isFinite(Date.parse(value));
}

function isList(value: unknown, validate: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && Array.from(value).every(validate);
}

function isTextList(value: unknown): value is string[] {
  return isList(value, isText);
}

function isOptional(value: unknown, validate: (item: unknown) => boolean): boolean {
  return value === undefined || validate(value);
}

function isOneOf(value: unknown, values: readonly string[]): boolean {
  return typeof value === 'string' && values.includes(value);
}
