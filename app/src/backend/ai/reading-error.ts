import { LocalError } from '../persistence/storage.ts'

// The user must still choose to resume a failed batch. Only that explicit
// retry may split the request, never a timeout or a credential failure.
export class ReadingBatchError extends LocalError {
  readonly usedTokens: number
  constructor(message: string, usedTokens = 0) {
    super(message)
    this.usedTokens = usedTokens
  }
}
