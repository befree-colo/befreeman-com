---
title: Ten-team migration from Vue 2 to Vue 3
summary: Coordinated a platform-wide migration from Vue 2 to Vue 3 across ten teams while keeping the platform stable.
role: liveperson-principal-engineer
skills: [css, html5, micro-frontends, typescript, webpack, vue, ci-cd, gitlab]
impact:
  - Kept the platform stable throughout a migration spanning 10 teams
  - Standardized architectural patterns across the teams' applications
  - Moved the platform off end-of-life Vue 2
  - Upgraded the shared UI component library that every module depends on
metrics:
  - { label: Teams migrated, value: "10" }
caseStudy: vue-3-platform-migration
featured: true
---
The hardest technical problem was moving from Vue 2's single global Vue to a separate app instance per micro-frontend,
so each one registered its own plugins and components without affecting the others. We got there in phases, through
Vue's `@vue/compat` compatibility build first and then to pure Vue 3.
