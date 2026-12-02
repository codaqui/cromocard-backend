const ORDER_NUMBER = /^#?(?:PED-)?0*(\d{1,9})$/i;

export interface OrderSearch {
  code?: number;
  text: string;
}

export function orderSearchOf(query: string): OrderSearch {
  const text = query.trim();
  const number = ORDER_NUMBER.exec(text)?.[1];
  return number === undefined ? { text } : { code: Number(number), text };
}
