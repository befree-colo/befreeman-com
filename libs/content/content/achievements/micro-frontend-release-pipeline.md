---
title: Staged release pipeline for UI micro-frontends
summary: Helped design shared GitLab components that give micro-frontend teams consistent builds and promote them from dev to production, one gated stage at a time.
role: liveperson-principal-engineer
skills: [gitlab, ci-cd, micro-frontends, gcp, artifactory]
impact:
  - Teams include shared GitLab components for consistent micro-frontend builds instead of maintaining their own pipelines
  - Static artifacts are promoted from dev to QA to staging to the production CDN buckets in GCP, and each stage requires a successful previous stage
  - A CDN inventory process lets micro-frontend owners find and clean up old, unused artifacts
  - GitLab jobs automatically bump the UI component library's version and publish it to the internal Artifactory
---

I did a lot of build and release work at LivePerson. With the release engineering team, I helped design GitLab
components that micro-frontend teams include in their pipelines, so every team builds the same way. The components
promote each build's static artifacts through dev, QA, staging and the production CDN buckets in GCP, and a stage only
runs after the previous one succeeds.

I also worked on a CDN inventory process, so micro-frontend owners could see what was deployed and clean up old, unused
artifacts. For the UI component library, I built the GitLab jobs that automatically bump its version and publish it to
our internal Artifactory.
