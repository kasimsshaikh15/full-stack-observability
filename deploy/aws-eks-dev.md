# Automatic dev deployment to EKS

The GitHub Actions workflow at `.github/workflows/deploy-eks-dev.yml` tests
both apps on pull requests and pushes to `main`. On `main`, it also builds
images tagged with the commit SHA, publishes them to the two ECR repositories,
and deploys them to the `observability-dev` namespace.

The deployment uses GitHub OIDC; do not add AWS access keys as GitHub secrets.
The deployment job is skipped until the `AWS_ROLE_ARN` repository variable is
configured.

## AWS prerequisites (Sydney)

The AWS resources must be in `ap-southeast-2`:

- ECR repositories `observability-frontend` and `observability-backend`.
- An EKS cluster named `observability-eks` (or set the
  `EKS_CLUSTER_NAME` GitHub variable).
- An EKS node role with ECR pull access so Kubernetes nodes can pull private
  images.
- The Amazon EBS CSI driver/storage class for the persistent volume requested
  by `deploy/k8s/otel-lgtm.yaml`.
- A public load balancer for the NGINX ingress controller. The workflow
  installs the controller; AWS may charge for its load balancer.
- EKS access for the GitHub deployment IAM role. For this dev setup, grant the
  role an EKS access entry with cluster-admin permissions. Use a narrower
  namespace-scoped policy for production.

The EKS control plane, worker capacity, EBS volume, and load balancer can all
incur charges. A billing budget only sends alerts; it does not cap spending.

## GitHub-to-AWS OIDC role

In IAM, create or reuse the GitHub Actions OIDC identity provider:

- Provider URL: `https://token.actions.githubusercontent.com`
- Audience: `sts.amazonaws.com`

Create an IAM role whose trust policy allows only this repository's `main`
branch. Replace `<AWS_ACCOUNT_ID>` with your AWS account ID:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::<AWS_ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:kasimshaikh15/full-stack-observability:ref:refs/heads/main"
      }
    }
  }]
}
```

Attach permissions allowing ECR image push to the two repositories and
`eks:DescribeCluster` for the target cluster. Add this role to the EKS cluster
through an EKS access entry; the cluster access entry grants Kubernetes API
permissions separately from IAM permissions.

## Configure GitHub

In the repository, open **Settings → Secrets and variables → Actions →
Variables** and add:

| Variable | Value |
|---|---|
| `AWS_ROLE_ARN` | ARN of the GitHub OIDC deployment role |
| `AWS_REGION` | `ap-southeast-2` (optional; this is the workflow default) |
| `EKS_CLUSTER_NAME` | `observability-eks` (optional; this is the workflow default) |

After the EKS prerequisites and variables are ready, push a commit to `main` or
run **Actions → Build and deploy dev to EKS → Run workflow**. The workflow
prints the ingress URL when the AWS load balancer is ready.
