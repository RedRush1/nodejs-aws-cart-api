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

    // ── VPC ──────────────────────────────────────────────────────────────────
    // Two AZs: public subnets (NAT gateways), private-with-egress subnets
    // (Lambda + RDS), isolated subnets are not used.
    const vpc = new ec2.Vpc(this, 'CartApiVpc', {
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
        {
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24,
        },
      ],
    });

    // ── Security groups ───────────────────────────────────────────────────────
    // Lambda SG — no inbound rules needed; outbound is unrestricted by default.
    const lambdaSecurityGroup = new ec2.SecurityGroup(
      this,
      'LambdaSecurityGroup',
      {
        vpc,
        description: 'Security group for Cart API Lambda function',
        allowAllOutbound: true,
      },
    );

    // RDS SG — only allows inbound PostgreSQL traffic from the Lambda SG.
    const dbSecurityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
      vpc,
      description: 'Security group for Cart API RDS instance',
      allowAllOutbound: false,
    });

    dbSecurityGroup.addIngressRule(
      lambdaSecurityGroup,
      ec2.Port.tcp(5432),
      'Lambda to RDS PostgreSQL',
    );

    // ── RDS subnet group (explicit private subnets) ───────────────────────────
    const dbSubnetGroup = new rds.SubnetGroup(this, 'DbSubnetGroup', {
      vpc,
      description: 'Subnet group for Cart API RDS instance',
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ── RDS PostgreSQL instance ───────────────────────────────────────────────
    const database = new rds.DatabaseInstance(this, 'CartApiDatabase', {
      // Engine: PostgreSQL 15
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_15,
      }),

      // Instance sizing — t3.micro is free-tier eligible
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),

      // Credentials auto-generated and stored in AWS Secrets Manager
      credentials: rds.Credentials.fromGeneratedSecret('postgres', {
        secretName: 'cart-api/db-credentials',
      }),

      // Storage
      allocatedStorage: 20, // GB — minimum for PostgreSQL
      maxAllocatedStorage: 100, // auto-scaling ceiling
      storageType: rds.StorageType.GP2,
      storageEncrypted: true,

      // Network placement
      vpc,
      subnetGroup: dbSubnetGroup,
      securityGroups: [dbSecurityGroup],
      publiclyAccessible: false,

      // Database defaults
      databaseName: 'cartapi',
      port: 5432,

      // Availability & maintenance
      multiAz: false,
      autoMinorVersionUpgrade: true,
      allowMajorVersionUpgrade: false,

      // Backups — disabled for dev; set to Duration.days(7) in production
      backupRetention: cdk.Duration.days(0),

      // Monitoring — disable enhanced monitoring to avoid extra cost
      monitoringInterval: cdk.Duration.seconds(0),

      // Removal policy — DESTROY is convenient for dev/course work
      deletionProtection: false,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ── Lambda function ───────────────────────────────────────────────────────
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

        // Place Lambda in the same private subnets as RDS so it can reach the
        // instance endpoint; the NAT gateway allows outbound internet access.
        vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        securityGroups: [lambdaSecurityGroup],

        environment: {
          DB_HOST: database.dbInstanceEndpointAddress,
          DB_PORT: database.dbInstanceEndpointPort,
          DB_NAME: 'cartapi',
          // Resolved from Secrets Manager at deploy time via CloudFormation
          DB_USERNAME: database
            .secret!.secretValueFromJson('username')
            .unsafeUnwrap(),
          DB_PASSWORD: database
            .secret!.secretValueFromJson('password')
            .unsafeUnwrap(),
          DB_SYNC: 'true',
        },

        bundling: {
          minify: false,
          sourceMap: true,
          // Mark optional NestJS peer-deps and native addons as external so
          // esbuild does not try to bundle them.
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

    // Allow Lambda to read the generated secret (IAM policy)
    database.secret?.grantRead(lambdaFunction);

    // ── API Gateway ───────────────────────────────────────────────────────────
    const api = new apigateway.RestApi(this, 'NestApi', {
      restApiName: 'Nest Service',
      description: 'This service serves a Nest.js application.',
    });

    const getLambdaIntegration = new apigateway.LambdaIntegration(
      lambdaFunction,
    );

    // Proxy every path and method through to the Lambda function
    api.root.addProxy({
      defaultIntegration: getLambdaIntegration,
      anyMethod: true,
    });

    // ── Stack outputs ─────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url,
      description: 'API Gateway endpoint URL',
    });

    new cdk.CfnOutput(this, 'DbEndpoint', {
      value: database.dbInstanceEndpointAddress,
      description: 'RDS instance endpoint',
    });

    new cdk.CfnOutput(this, 'DbSecretArn', {
      value: database.secret!.secretArn,
      description: 'Secrets Manager ARN for DB credentials',
    });
  }
}
