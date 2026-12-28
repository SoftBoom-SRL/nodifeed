import type { Queryable } from './db.js'

export type NotificationType = 'request' | 'edited' | 'passed' | 'returned' | 'answered' | 'withdrawn' | 'reminder'

export const enqueue = (q: Queryable, userId: string, type: NotificationType, decisionId: string, sendAfter: Date) =>
  q.query('insert into notifications (user_id, type, decision_id, send_after) values ($1, $2, $3, $4)',
    [userId, type, decisionId, sendAfter])

/** Toglie le notifiche non ancora partite, per esempio quando si annulla. */
export const unqueue = (q: Queryable, decisionId: string, types: NotificationType[]) =>
  q.query('delete from notifications where decision_id = $1 and done_at is null and type = any($2)', [decisionId, types])
