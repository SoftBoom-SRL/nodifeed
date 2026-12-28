import { timingSafeEqual } from 'node:crypto'
import { openSession, USER_COLUMNS, type User } from './auth.js'
import type { Ctx } from './ctx.js'
import { tx, type Tx } from './db.js'
import { insertDecision, type NewDecision } from './decisions.js'
import { unqueue } from './notify.js'
import { after, HOUR, MINUTE, SECOND, sha256 } from './util.js'

/**
 * L'accesso per chi controlla l'app negli store. Il link si può usare quante volte serve: ogni volta nasce
 * un'azienda di prova separata, con colleghi finti. Dopo 30 giorni si cancella da sola (`cleanup` in push.ts).
 */
export const REVIEWER = 'Alex'

export const isReview = (ctx: Ctx, token: string) => {
  const secret = ctx.config.REVIEW_TOKEN
  return !!secret && timingSafeEqual(Buffer.from(sha256(token)), Buffer.from(sha256(secret)))
}

export async function openReview(ctx: Ctx, token: string) {
  if (!isReview(ctx, token)) return null
  const r = await tx(ctx.db, async t => {
    const now = ctx.now()
    const laura = await person(t, 'Laura', 'Amministrazione e fornitori.', now)
    const org = await t.query<{ id: string }>(
      'insert into organizations (name, owner_id, created_at, demo) values ($1, $2, $3, true) returning id',
      ['Azienda di prova', laura, now])
    const org_id = org.rows[0]!.id
    const paolo = await person(t, 'Paolo', 'Prodotto e clienti.', now)
    const alex = await person(t, REVIEWER, '', now)
    await t.query('insert into memberships (user_id, org_id, joined_at) select unnest($3::uuid[]), $1, $2', [org_id, now, [laura, paolo, alex]])

    const ask = (from: string, minutes: number, d: Omit<NewDecision, 'source'>, notifyAt = now) =>
      insertDecision(t, { id: from, org_id }, { source: 'Claude', ...d }, after(now, -minutes * MINUTE), notifyAt)
    // Il tempo di accettare le notifiche: così arriva anche quella vera
    await ask(paolo, 9, { to: alex, question: 'Diamo il 10% di sconto a Studio Aurora per altri due anni?', context: 'Da 1.200 a 1.080 € al mese.', options: null }, after(now, 90 * SECOND))
    await ask(laura, 7, {
      to: alex, question: 'Come rilasciamo l’area clienti?', context: 'I documenti oltre i 20 MB non si caricano.',
      options: [
        { label: 'Subito, con un avviso', detail: 'Il limite è scritto nella pagina', recommended: true },
        { label: 'Dopo la correzione', detail: 'La data slitta', recommended: false },
      ],
    })
    await ask(laura, 5, { to: alex, question: 'Paghiamo subito la fattura dell’hosting?', context: '1.805 € invece di 1.900 €.', options: null })
    const old = await ask(alex, 26 * 60, { to: laura, question: 'Accettiamo il preventivo per le foto?', context: '', options: null })
    const answered = after(now, -25 * HOUR)
    await t.query(
      `update decisions set outcome_type = 'answered', outcome_option = 1, outcome_by = $2, outcome_reason = $3,
         outcome_at = $4, final_at = $4, updated_at = $4 where id = $1`,
      [old.id, laura, 'Costa il doppio dell’ultima volta', answered])
    await unqueue(t, old.id, ['request'])

    const { rows } = await t.query<User>(`select ${USER_COLUMNS} from users u where u.id = $1`, [alex])
    return { token: await openSession(ctx, t, alex), user: rows[0]! }
  })
  return r
}

const person = async (t: Tx, name: string, bio: string, now: Date) =>
  (await t.query<{ id: string }>('insert into users (name, bio, created_at) values ($1, $2, $3) returning id', [name, bio, now])).rows[0]!.id
