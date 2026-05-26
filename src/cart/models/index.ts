export enum CartStatuses {
  OPEN = 'OPEN',
  ORDERED = 'ORDERED',
}

export type CartItem = {
  product_id: string;
  count: number;
};

export type Cart = {
  id: string;
  user_id: string;
  status: CartStatuses;
  items: CartItem[];
};
