// =====================================================================
// CI/CD for Angular frontend + Quarkus backend (one repo, two folders)
//
//  1. Detect which part changed (frontend/, backend/ or both)
//  2. Backend:  mvnw verify  (unit + integration tests, uses Docker)
//     Frontend: npm ci, lint, unit tests, production build
//  3. SonarQube analysis + quality gate
//  4. Build Docker images, scan with Trivy, push to registry
//  5. End-to-end: start full stack with Docker Compose, run Playwright
//  6. Deploy to DEV with Helm (main branch)
//  7. Manual approval -> deploy to PROD
// =====================================================================
pipeline {
  // Agent needs: JDK 21, Node 22, Docker, kubectl, helm, trivy
  agent { label 'linux-docker' }

  options {
    timestamps()
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '30'))
    timeout(time: 60, unit: 'MINUTES')
  }

  parameters {
    booleanParam(name: 'FORCE_ALL', defaultValue: false, description: 'Build frontend and backend even if unchanged')
    booleanParam(name: 'RUN_E2E',   defaultValue: true,  description: 'Run Playwright end-to-end tests')
  }

  environment {
    REGISTRY  = 'docker.io/your-dockerhub-user'     // or <account>.dkr.ecr.<region>.amazonaws.com
    TAG       = "${env.GIT_COMMIT.take(8)}"
    FRONT_IMG = "${REGISTRY}/observability-frontend"
    BACK_IMG  = "${REGISTRY}/observability-backend"
  }

  stages {

    stage('Detect changes') {
      steps {
        script {
          def base = env.GIT_PREVIOUS_SUCCESSFUL_COMMIT ?: 'HEAD~1'
          def files = sh(script: "git diff --name-only ${base} HEAD || true", returnStdout: true).trim()
          def ciChanged = files.split('\n').any { it in ['Jenkinsfile', 'docker-compose.yml'] || it.startsWith('deploy/') }

          env.BUILD_FRONTEND = (params.FORCE_ALL || ciChanged || files.contains('frontend/')).toString()
          env.BUILD_BACKEND  = (params.FORCE_ALL || ciChanged || files.contains('backend/')).toString()
          echo "Frontend: ${env.BUILD_FRONTEND}, Backend: ${env.BUILD_BACKEND}"
        }
      }
    }

    stage('Build & test') {
      parallel {

        stage('Backend') {
          when { environment name: 'BUILD_BACKEND', value: 'true' }
          steps {
            dir('backend') {
              sh '''
                sed -i 's/\\r$//' mvnw && chmod +x mvnw
                # Unit + integration tests; Quarkus DevServices/Testcontainers
                # start their containers through the agent's Docker
                ./mvnw -B verify
              '''
            }
          }
          post {
            always {
              junit allowEmptyResults: true,
                    testResults: 'backend/target/surefire-reports/*.xml, backend/target/failsafe-reports/*.xml'
            }
          }
        }

        stage('Frontend') {
          when { environment name: 'BUILD_FRONTEND', value: 'true' }
          steps {
            dir('frontend') {
              sh '''
                npm ci
                npm run lint --if-present
                # Karma: single run in headless Chrome.
                # CHECK: if you use Jest/Vitest, replace with: npm test -- --ci
                npx ng test --watch=false --browsers=ChromeHeadless --code-coverage
                npx ng build --configuration production
              '''
            }
          }
        }
      }
    }

    stage('SonarQube') {
      when { anyOf { environment name: 'BUILD_BACKEND', value: 'true'; environment name: 'BUILD_FRONTEND', value: 'true' } }
      steps {
        withSonarQubeEnv('sonarqube') {
          script {
            if (env.BUILD_BACKEND == 'true') {
              dir('backend') { sh './mvnw -B sonar:sonar -Dsonar.projectKey=observability-backend' }
            }
            if (env.BUILD_FRONTEND == 'true') {
              dir('frontend') {
                sh '''
                  npx --yes sonarqube-scanner \
                    -Dsonar.projectKey=observability-frontend \
                    -Dsonar.sources=src \
                    -Dsonar.exclusions=**/*.spec.ts \
                    -Dsonar.javascript.lcov.reportPaths=coverage/**/lcov.info
                '''
              }
            }
          }
        }
        timeout(time: 10, unit: 'MINUTES') {
          waitForQualityGate abortPipeline: true
        }
      }
    }

    stage('Docker build & scan') {
      parallel {
        stage('Backend image') {
          when { environment name: 'BUILD_BACKEND', value: 'true' }
          steps {
            sh '''
              docker build -t $BACK_IMG:$TAG backend/
              trivy image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed $BACK_IMG:$TAG
            '''
          }
        }
        stage('Frontend image') {
          when { environment name: 'BUILD_FRONTEND', value: 'true' }
          steps {
            sh '''
              docker build -t $FRONT_IMG:$TAG frontend/
              trivy image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed $FRONT_IMG:$TAG
            '''
          }
        }
      }
    }

    stage('End-to-end tests') {
      when { expression { params.RUN_E2E && (env.BUILD_FRONTEND == 'true' || env.BUILD_BACKEND == 'true') } }
      steps {
        script {
          // Use the image that was just built, or the last one in the registry
          // for the part that did not change
          sh '''
            export REGISTRY TAG
            if [ "$BUILD_BACKEND" != "true" ]; then
              docker pull $BACK_IMG:latest && docker tag $BACK_IMG:latest $BACK_IMG:$TAG
            fi
            if [ "$BUILD_FRONTEND" != "true" ]; then
              docker pull $FRONT_IMG:latest && docker tag $FRONT_IMG:latest $FRONT_IMG:$TAG
            fi

            docker compose -p e2e-$BUILD_NUMBER up -d --no-build
            # wait until the app answers through Nginx
            for i in $(seq 1 60); do curl -sf http://localhost:8081/healthz && break; sleep 2; done
          '''
          dir('frontend') {
            sh '''
              npx playwright install --with-deps chromium
              # CHECK: point Playwright's baseURL at the running stack
              PLAYWRIGHT_BASE_URL=http://localhost:8081 npm run e2e -- --reporter=junit,html
            '''
          }
        }
      }
      post {
        always {
          sh 'docker compose -p e2e-$BUILD_NUMBER logs backend > backend-e2e.log || true'
          sh 'docker compose -p e2e-$BUILD_NUMBER down -v || true'
          junit allowEmptyResults: true, testResults: 'frontend/test-results/**/*.xml'
          archiveArtifacts allowEmptyArchive: true, artifacts: 'frontend/playwright-report/**, backend-e2e.log'
        }
      }
    }

    stage('Push images') {
      when { branch 'main' }
      steps {
        withCredentials([usernamePassword(credentialsId: 'registry-creds', usernameVariable: 'REG_USER', passwordVariable: 'REG_PASS')]) {
          sh '''
            echo "$REG_PASS" | docker login -u "$REG_USER" --password-stdin ${REGISTRY%%/*}
            for img in $BACK_IMG $FRONT_IMG; do
              if docker image inspect $img:$TAG >/dev/null 2>&1; then
                docker push $img:$TAG
                docker tag  $img:$TAG $img:latest && docker push $img:latest
              fi
            done
          '''
        }
      }
    }

    stage('Deploy DEV') {
      when { branch 'main' }
      steps {
        script { helmDeploy('dev') }
      }
    }

    stage('Approve PROD') {
      when { branch 'main' }
      steps {
        timeout(time: 1, unit: 'DAYS') {
          input message: "Deploy ${TAG} to PROD?", ok: 'Deploy', submitter: 'release-managers'
        }
      }
    }

    stage('Deploy PROD') {
      when { branch 'main' }
      steps {
        script { helmDeploy('prod') }
      }
    }
  }

  post {
    failure { echo "Build failed: ${env.BUILD_URL}" }   // add mail/Slack/Teams notification here
    always  { sh 'docker image prune -f || true'; cleanWs() }
  }
}

// Upgrade only the parts that changed; --atomic rolls back automatically
// if the new pods don't become healthy.
def helmDeploy(String envName) {
  withKubeConfig([credentialsId: "kubeconfig-${envName}"]) {
    if (env.BUILD_BACKEND == 'true') {
      sh """
        helm upgrade --install backend deploy/helm/app-chart \
          -n observability-${envName} --create-namespace \
          -f deploy/helm/values/backend-${envName}.yaml \
          --set image.tag=${TAG} --atomic --timeout 5m
      """
    }
    if (env.BUILD_FRONTEND == 'true') {
      sh """
        helm upgrade --install frontend deploy/helm/app-chart \
          -n observability-${envName} --create-namespace \
          -f deploy/helm/values/frontend-${envName}.yaml \
          --set image.tag=${TAG} --atomic --timeout 5m
      """
    }
  }
}
