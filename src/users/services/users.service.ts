import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../models';
import { UserEntity } from '../entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
  ) {}

  findOne(name: string): Promise<UserEntity | null> {
    return this.usersRepository.findOne({ where: { name } });
  }

  createOne({ name, password }: User): Promise<UserEntity> {
    const user = this.usersRepository.create({ name, password });
    return this.usersRepository.save(user);
  }
}
