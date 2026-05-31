import { CartItemEntity } from '../entities/cart-item.entity';

// Product prices are not stored in the cart; total must be resolved via a
// product service. Returns 0 until a pricing source is wired in.
export function calculateCartTotal(items: CartItemEntity[]): number {
  return 0;
}
