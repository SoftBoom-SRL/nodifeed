/**
 * Scelte di prodotto ancora da confermare, raccolte qui per cambiarle in un punto solo.
 */
export type CardAction = 'yes' | 'no' | 'pass' | null;

export const config = {
  /** Cosa fa la carta di una domanda sì/no quando la si trascina. null spegne il gesto. */
  gestures: { right: 'yes', left: 'no', up: 'pass' } as Record<'right' | 'left' | 'up', CardAction>,
  /** Quanto bisogna trascinare la carta perché il gesto valga, in punti. */
  swipeDistance: 96,
  /** Un gesto veloce vale anche se corto, in punti al secondo. */
  swipeVelocity: 900,
  /**
   * Rispondere No, Passa o Sì dalla notifica. Se un giorno la notifica non mostrerà la domanda va
   * messo a false: nessuno deve poter rispondere a qualcosa che non ha letto. Il testo della
   * notifica lo scrive il server.
   */
  answerFromNotification: true,
  /** Su iPhone il telefono va sbloccato prima che la risposta dalla notifica parta. */
  unlockToAnswer: true,
  /** Ogni quanto l'app aperta controlla se ci sono novità, in millisecondi. */
  refreshEvery: 20_000,
};
