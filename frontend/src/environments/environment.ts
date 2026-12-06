import { APP_VERSION } from './version';

export const environment = {
  production: true,
  apiBaseUrl: '',
  telemetry: {
    serviceName: 'observability-client',
    serviceVersion: APP_VERSION,
    deploymentEnvironment: 'dev',
    traceExportUrl: '/otel/v1/traces',
    metricExportUrl: '/otel/v1/metrics',
    logExportUrl: '/otel/v1/logs',
    traceSampleRatio: 1,
    metricExportIntervalMillis: 10000,
    propagateTraceHeaderCorsUrls: [/\/(utils|api)\//],
    ignoreUrls: ['/otel/v1/traces', '/otel/v1/metrics', '/otel/v1/logs'],
  },
};
