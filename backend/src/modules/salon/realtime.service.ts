import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';

export interface SalonEvent {
  type: 'queue.changed' | 'shift.changed' | 'appointments.changed' | 'cashier.changed';
  branchId: string;
  customerIds?: string[];
}

@Injectable()
export class SalonRealtime {
  private readonly emitter = new EventEmitter();

  publish(event: SalonEvent) {
    this.emitter.emit('change', event);
  }

  subscribe(callback: (event: SalonEvent) => void) {
    this.emitter.on('change', callback);
    return () => this.emitter.off('change', callback);
  }
}
