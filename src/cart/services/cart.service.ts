import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CartStatuses } from '../models';
import { CartEntity } from '../entities/cart.entity';
import { CartItemEntity } from '../entities/cart-item.entity';
import { PutCartPayload } from 'src/order/type';

@Injectable()
export class CartService {
  constructor(
    @InjectRepository(CartEntity)
    private readonly cartRepository: Repository<CartEntity>,
    @InjectRepository(CartItemEntity)
    private readonly cartItemRepository: Repository<CartItemEntity>,
  ) {}

  findByUserId(userId: string): Promise<CartEntity | null> {
    return this.cartRepository.findOne({ where: { user_id: userId } });
  }

  async createByUserId(user_id: string): Promise<CartEntity> {
    const cart = this.cartRepository.create({
      user_id,
      status: CartStatuses.OPEN,
      items: [],
    });
    return this.cartRepository.save(cart);
  }

  async findOrCreateByUserId(userId: string): Promise<CartEntity> {
    const cart = await this.findByUserId(userId);
    return cart ?? this.createByUserId(userId);
  }

  async updateByUserId(
    userId: string,
    payload: PutCartPayload,
  ): Promise<CartEntity> {
    const cart = await this.findOrCreateByUserId(userId);

    const existingItem = cart.items.find(
      (item) => item.product.id === payload.product.id,
    );

    if (existingItem) {
      if (payload.count === 0) {
        await this.cartItemRepository.remove(existingItem);
      } else {
        existingItem.count = payload.count;
        await this.cartItemRepository.save(existingItem);
      }
    } else if (payload.count > 0) {
      const newItem = this.cartItemRepository.create({
        cart,
        product: payload.product,
        count: payload.count,
      });
      await this.cartItemRepository.save(newItem);
    }

    return this.cartRepository.findOne({ where: { id: cart.id } });
  }

  async removeByUserId(userId: string): Promise<void> {
    const cart = await this.findByUserId(userId);
    if (cart) {
      await this.cartRepository.remove(cart);
    }
  }
}
