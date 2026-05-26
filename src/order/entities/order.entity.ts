import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('orders')
export class OrderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  cartId: string;

  @Column('jsonb')
  items: Array<{ productId: string; count: number }>;

  @Column('jsonb')
  address: {
    address: string;
    firstName: string;
    lastName: string;
    comment: string;
  };

  @Column('decimal', { precision: 10, scale: 2 })
  total: number;

  @Column('jsonb')
  statusHistory: Array<{
    status: string;
    timestamp: number;
    comment: string;
  }>;
}
