import { NestFactory } from '@nestjs/core';
import serverlessHttp from 'serverless-http';
import helmet from 'helmet';
import { AppModule } from './app.module';

let server: ReturnType<typeof serverlessHttp>;

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: (req, callback) => callback(null, true) });
  app.use(helmet());
  await app.init();
  return serverlessHttp(app.getHttpAdapter().getInstance());
}

export const handler = async (event: any, context: any) => {
  if (!server) {
    server = await bootstrap();
  }
  return server(event, context);
};
