export interface ProcessedEvent {
  eventId: string;
  deliveryIds: string[];
  processedAt: string;
}

export class IdempotencyLedger {
  private readonly events = new Map<string, ProcessedEvent>();

  has(eventId: string): boolean {
    return this.events.has(eventId);
  }

  record(eventId: string, deliveryId: string): ProcessedEvent {
    const current = this.events.get(eventId);
    if (current) {
      if (!current.deliveryIds.includes(deliveryId)) current.deliveryIds.push(deliveryId);
      return current;
    }
    const record: ProcessedEvent = {
      eventId,
      deliveryIds: [deliveryId],
      processedAt: new Date().toISOString(),
    };
    this.events.set(eventId, record);
    return record;
  }

  size(): number {
    return this.events.size;
  }
}
