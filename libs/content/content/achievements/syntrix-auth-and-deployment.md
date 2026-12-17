---
title: Multi-tenant authentication and multi-region deployment for Syntrix
summary: Designed Syntrix's tenant-based authentication and wrote the Helm charts that deploy it to multiple GKE regions with high availability.
role: liveperson-principal-engineer
skills: [auth0, oauth-oidc, helm, gke, gcp, couchbase, nestjs, opentelemetry, grafana, sentry, high-availability, ci-cd, gitlab]
impact:
  - Tenant-based multi-tenant authentication with Auth0 (OAuth2/OIDC) for both user and machine-to-machine access
  - Highly available deployment to multiple GKE regions from Helm charts I wrote
  - Production monitored with OpenTelemetry, Grafana, and Sentry
  - Released with canary deployments
caseStudy: syntrix-concept-to-production
---

I designed the tenant-based authentication with Auth0, covering both users and machine-to-machine access over OAuth2 and
OIDC. I wrote the Helm charts that deploy Syntrix to multiple GKE regions with high availability, set up Couchbase
persistence, served the UI through GCP Cloud CDN, and hardened the NestJS API with Helmet security headers.
