// Record payment pressed away from the card's register (the budget's inspector): the register it goes to opens its new
// row with the payment filled in, once. Not in the address, so a reload or Back doesn't start it again.
let asked: string | null = null;

export function askPayment(cardId: string): void {
  asked = cardId;
}

/** Whether register `page` was asked to start a payment, answered once; any other page drops the ask. */
export function takePayment(page: string): boolean {
  const mine = asked === page;
  asked = null;
  return mine;
}
