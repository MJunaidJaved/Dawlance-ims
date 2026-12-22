import { v7 as uuidV7 } from 'uuid';

export interface IdGenerator {
  next(): string;
}

export class UuidV7Generator implements IdGenerator {
  next(): string {
    return uuidV7();
  }
}
