# Quarkus backend (JVM mode, fast-jar)
# Build:  docker build -t <registry>/observability-backend:<tag> backend/

############ Stage 1: build ############
FROM eclipse-temurin:25-jdk AS build
WORKDIR /build

# Maven wrapper first, so dependency download is cached until pom.xml changes
COPY mvnw pom.xml ./
COPY .mvn .mvn
# Fix Windows line endings + execute bit (repo was created on Windows)
RUN sed -i 's/\r$//' mvnw && chmod +x mvnw \
 && ./mvnw -B -q dependency:go-offline

COPY src src
# Tests run in the pipeline, not inside the image build
RUN ./mvnw -B package -DskipTests

############ Stage 2: runtime ############
FROM eclipse-temurin:25-jre-alpine
WORKDIR /deployments

RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app

# Quarkus fast-jar layout: copy in 4 layers, from least to most often changed
COPY --from=build --chown=10001:10001 /build/target/quarkus-app/lib/       lib/
COPY --from=build --chown=10001:10001 /build/target/quarkus-app/*.jar      ./
COPY --from=build --chown=10001:10001 /build/target/quarkus-app/app/       app/
COPY --from=build --chown=10001:10001 /build/target/quarkus-app/quarkus/   quarkus/

USER 10001
EXPOSE 8080

# Runtime config comes from environment variables, e.g.
#   QUARKUS_OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4317
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -Djava.util.logging.manager=org.jboss.logmanager.LogManager -Dquarkus.http.host=0.0.0.0"
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar quarkus-run.jar"]
