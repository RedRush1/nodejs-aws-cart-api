import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import { aws_apigateway as apigateway } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as path from 'path';
import { Construct } from 'constructs';

export class CartApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // VPC — public + private subnets across 2 AZs
    const vpc = new ec2.Vpc(this, 'CartApiVpc', {
      maxAzs: 2,
      natGateways: 1,
    });

    // Security group for the RDS instance
    const dbSecurityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
      vpc,
      description: 'Allow Lambda to reach PostgreSQL',
    });

    // Security group for the Lambda function
    const lambdaSecurityGroup = new ec2.SecurityGroup(
      this,
      'LambdaSecurityGroup',
      { vpc, description: 'Lambda security group' },
    );

    dbSecurityGroup.addIngressRule(
      lambdaSecurityGroup,
      ec2.Port.tcp(5432),
      'Lambda to RDS PostgreSQL',
    );

    // RDS PostgreSQL instance with auto-generated credentials in Secrets Manager
    const database = new rds.DatabaseInstance(this, 'CartApiDatabase', {
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_15,
      }),
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),
      credentials: rds.Credentials.fromGeneratedSecret('postgres'),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [dbSecurityGroup],
      databaseName: 'cartapi',
      deletionProtection: false,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Lambda function — NestJS app via serverless-http
    const lambdaFunction = new lambdaNodejs.NodejsFunction(
      this,
      'LambdaFunction',
      {
        runtime: lambda.Runtime.NODEJS_20_X,
        entry: path.join(__dirname, '../../src/lambda.ts'),
        projectRoot: path.join(__dirname, '../..'),
        depsLockFilePath: path.join(__dirname, '../../package-lock.json'),
        handler: 'handler',
        timeout: cdk.Duration.seconds(30),
        memorySize: 512,
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        securityGroups: [lambdaSecurityGroup],
        environment: {
          DB_HOST: database.dbInstanceEndpointAddress,
          DB_PORT: database.dbInstanceEndpointPort,
          DB_NAME: 'cartapi',
          // Username and password are resolved from the generated secret at deploy time
          DB_USERNAME: database.secret!
            .secretValueFromJson('username')
            .unsafeUnwrap(),
          DB_PASSWORD: database.secret!
            .secretValueFromJson('password')
            .unsafeUnwrap(),
          DB_SYNC: 'true',
        },
        bundling: {
          minify: false,
          sourceMap: true,
          externalModules: [
            'pg-native',
            'class-transformer',
            'class-validator',
            '@nestjs/microservices',
            '@nestjs/websockets',
          ],
          tsconfig: path.join(__dirname, '../../tsconfig.build.json'),
        },
      },
    );

    // Grant Lambda permission to read the DB secret
    database.secret?.grantRead(lambdaFunction);

    // API Gateway REST API
    const api = new apigateway.RestApi(this, 'NestApi', {
      restApiName: 'Nest Service',
      description: 'This service serves a Nest.js application.',
    });

    const getLambdaIntegration = new apigateway.LambdaIntegration(
      lambdaFunction,
    );

    // Proxy all requests to the Lambda function
    api.root.addProxy({
      defaultIntegration: getLambdaIntegration,
      anyMethod: true,
    });

    // Outputs
    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url,
      description: 'API Gateway URL',
    });

    new cdk.CfnOutput(this, 'DbEndpoint', {
      value: database.dbInstanceEndpointAddress,
      description: 'RDS endpoint',
    });
  }
}
