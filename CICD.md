# CI/CD setup: Angular frontend + Quarkus backend

Copy these files into the **root of your repo** (next to `frontend/` and `backend/`):

```
Observability/
├── Jenkinsfile                         pipeline
├── docker-compose.yml                  full stack on one machine / CI e2e tests
├── frontend/
│   ├── Dockerfile                      Node build -> Nginx (non-root, port 8080)
│   ├── nginx.conf.template             serves Angular, proxies /api and /v1 to backend
│   └── .dockerignore
├── backend/
│   ├── Dockerfile                      Maven wrapper build -> JRE 21 (non-root)
│   └── .dockerignore
└── deploy/
    ├── helm/app-chart/                 one chart for both apps
    ├── helm/values/                    frontend-dev/prod, backend-dev/prod
    └── k8s/otel-lgtm.yaml              Collector + Grafana + Tempo + Loki + Prometheus
```

## How requests flow

```
Browser ──► Ingress ──► frontend (Nginx)
                          ├─ /          Angular files
                          ├─ /api/*  ─► backend (Quarkus) ──OTLP gRPC :4317──► otel-lgtm
                          └─ /v1/*   ─► backend (telemetry proxy) ─OTLP HTTP :4318─► otel-lgtm
```

Only the frontend is public. The backend and the Collector stay inside the
cluster, which keeps the design from your README (Collector never exposed).

## Pipeline stages

| Stage | What happens |
|---|---|
| Detect changes | Builds only `frontend/`, `backend/` or both |
| Build & test (parallel) | Backend: `mvnw verify`. Frontend: `npm ci`, lint, unit tests, prod build |
| SonarQube | Two projects (backend, frontend), pipeline stops if the quality gate fails |
| Docker build & scan | Images tagged with the Git commit, Trivy fails on HIGH/CRITICAL |
| End-to-end | `docker compose up`, then Playwright against http://localhost:8081 |
| Push images | `main` branch only, pushes `<sha>` and `latest` |
| Deploy DEV | `helm upgrade --install --atomic` (auto-rollback if pods are unhealthy) |
| Approve PROD | Manual click by `release-managers` |
| Deploy PROD | Same Helm command with prod values |

## Step-by-step setup

### 1. Try it locally first
```bash
docker compose up -d --build
# App:     http://localhost:8081
# Grafana: http://localhost:3000  (admin / admin)
```
If this works, the Dockerfiles are correct for your code.

### 2. Jenkins
- **Agent** with label `linux-docker` that has: JDK 21, Node 22, Docker, `kubectl`, `helm`, `trivy`.
  The Jenkins user must be in the `docker` group (backend tests start containers).
- **Plugins:** Pipeline, Git, Docker Pipeline, Kubernetes CLI, SonarQube Scanner, JUnit.
- **Credentials:**
  - `registry-creds`: Docker Hub / ECR username + password or token
  - `kubeconfig-dev`, `kubeconfig-prod`: kubeconfig files (Secret file)
- **SonarQube:** add a server named `sonarqube` under *Manage Jenkins > System*.
- **Job:** New Item > *Multibranch Pipeline* > point at your Git repo.
- **Webhook:** in GitHub, *Settings > Webhooks*, URL `https://<jenkins>/github-webhook/`.

### 3. Kubernetes (once per environment)
```bash
kubectl create namespace observability-dev
kubectl apply -n observability-dev -f deploy/k8s/otel-lgtm.yaml
```
After that, every push to `main` deploys automatically.

## Things to check in your code (marked `CHECK` in the files)

1. **API path.** Nginx forwards `/api/*` and `/v1/*` to the backend. Change these
   in `frontend/nginx.conf.template` if your REST endpoints or telemetry-proxy
   endpoints use other paths.
2. **Frontend API URL.** In `src/environments/environment.prod.ts` (or wherever
   the backend URL is set), use a relative URL such as `/api` instead of
   `http://localhost:8080`, so the browser calls Nginx.
3. **Telemetry-proxy target.** If the backend forwards frontend telemetry using
   its own config property, set it as an env var in `docker-compose.yml` and the
   `backend-*.yaml` values (Quarkus maps `my.prop` to `MY_PROP`).
4. **Frontend unit tests.** The pipeline assumes Karma (`ng test`). For Jest or
   Vitest, change the command in the Jenkinsfile.
5. **Playwright base URL.** Make `playwright.config.ts` read
   `process.env.PLAYWRIGHT_BASE_URL` and disable its `webServer` block in CI.
6. **Health checks.** Add `quarkus-smallrye-health` to the backend, then
   uncomment the `/q/health/*` probes in `backend-*.yaml`.
7. **Java version.** The images use Java 21. Change `21` in `backend/Dockerfile`
   if your `pom.xml` targets another version.

## Moving to AWS later
- Registry: set `REGISTRY` to `<account>.dkr.ecr.<region>.amazonaws.com` and log in with `aws ecr get-login-password`.
- Cluster: EKS, with the AWS Load Balancer Controller (`ingress.className: alb`).
- Telemetry at scale: replace `otel-lgtm` with the separate Collector, Tempo, Loki, Prometheus and Grafana Helm charts.
