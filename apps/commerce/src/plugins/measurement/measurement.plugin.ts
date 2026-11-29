import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, Permission, PermissionDefinition, PluginCommonModule, RequestContext, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import { OperationsPlugin } from '../operations/operations.plugin';
import { MeasurementService } from './measurement.service';
import { MEASUREMENT_OPTIONS, type MeasurementOptions } from './types';

export const measurementPermissions = ['ReadMeasurement', 'ManageMeasurement'].map(
  (name) => new PermissionDefinition({ name, description: `S22 : ${name}` }),
);
const permission = (name: string) => measurementPermissions.find((p) => p.Permission === name)!.Permission;

@Resolver()
export class MeasurementAdminResolver {
  constructor(private readonly measurement: MeasurementService) {}
  @Query()
  @Allow(permission('ReadMeasurement'))
  measurementMetrics() {
    return this.measurement.metrics();
  }
  @Query()
  @Allow(permission('ReadMeasurement'))
  measurementSales(@Ctx() ctx: RequestContext, @Args('from') from: string, @Args('to') to: string) {
    return this.measurement.sales(ctx, from, to);
  }
  @Query()
  @Allow(permission('ReadMeasurement'))
  measurementFunnel(@Ctx() ctx: RequestContext, @Args('from') from: string, @Args('to') to: string) {
    return this.measurement.funnel(ctx, from, to);
  }
  @Query()
  @Allow(permission('ReadMeasurement'))
  measurementCollection(@Ctx() ctx: RequestContext) {
    return this.measurement.collection(ctx);
  }
  @Query()
  @Allow(permission('ReadMeasurement'))
  measurementReconciliation(@Ctx() ctx: RequestContext, @Args('from') from: string, @Args('to') to: string) {
    return this.measurement.reconciliation(ctx, from, to);
  }
  @Mutation()
  @Allow(permission('ManageMeasurement'))
  reconcileMeasurement(@Ctx() ctx: RequestContext, @Args('from') from: string, @Args('to') to: string) {
    return this.measurement.reconcile(ctx, from, to);
  }
  @Mutation()
  @Allow(permission('ManageMeasurement'))
  acknowledgeMeasurementAnomaly(@Ctx() ctx: RequestContext, @Args('id') id: string) {
    return this.measurement.acknowledge(ctx, id);
  }
  @Mutation()
  @Allow(permission('ManageMeasurement'))
  rebuildMeasurementProjection(@Ctx() ctx: RequestContext, @Args('projection') projection: string) {
    return this.measurement.rebuild(ctx, projection);
  }
}

@Resolver()
export class MeasurementShopResolver {
  constructor(private readonly measurement: MeasurementService) {}
  // Écriture publique bornée aux compteurs de navigation.
  @Mutation()
  @Allow(Permission.Public)
  collectNavigation(@Ctx() ctx: RequestContext, @Args('input') input: unknown) {
    return this.measurement.collectNavigation(ctx, input);
  }
}

@VendurePlugin({
  imports: [PluginCommonModule, OperationsPlugin],
  providers: [MeasurementService, { provide: MEASUREMENT_OPTIONS, useFactory: () => MeasurementPlugin.options }],
  exports: [MeasurementService],
  configuration: (config) => {
    config.authOptions.customPermissions.push(...measurementPermissions);
    return config;
  },
  adminApiExtensions: {
    schema: gql`
      extend type Query {
        measurementMetrics: JSON!
        measurementSales(from: String!, to: String!): JSON!
        measurementFunnel(from: String!, to: String!): JSON!
        measurementCollection: JSON!
        measurementReconciliation(from: String!, to: String!): JSON!
      }
      extend type Mutation {
        reconcileMeasurement(from: String!, to: String!): JSON!
        rebuildMeasurementProjection(projection: String!): JSON!
        acknowledgeMeasurementAnomaly(id: String!): Boolean!
      }
    `,
    resolvers: [MeasurementAdminResolver],
  },
  shopApiExtensions: {
    schema: gql`
      extend type Mutation {
        collectNavigation(input: JSON!): JSON!
      }
    `,
    resolvers: [MeasurementShopResolver],
  },
  // Vues tunnel et ventes (S22b). Elles n'apparaissent qu'une fois le plugin inscrit au registre.
  dashboard: '../../../../dashboard/src/extensions/measurement/index.tsx',
  compatibility: '3.8.0',
})
export class MeasurementPlugin {
  static options: MeasurementOptions;
  static init(options: MeasurementOptions) {
    if (!Array.isArray(options.sources) || options.sources.some((s) => !s.module || !['server', 'provider'].includes(s.kind)))
      throw new Error('MEASUREMENT_CONFIGURATION_REQUIRED');
    this.options = options;
    return MeasurementPlugin;
  }
}
