# Bootstrap

One-time stack that the rest of `infra/` depends on. It creates, in `us-east-1`:

- `intercede-tfstate-<account-id>`: the S3 bucket for remote state, versioned, encrypted, private and TLS-only.
- No GitHub Actions OIDC provider. An account holds only one provider per URL, and this account shares it with other projects, so the stack looks it up rather than owning it. It must already exist and accept the `sts.amazonaws.com` audience; on a fresh account, create it once by hand first.
- `github-actions-intercede-plan`: assumable from `pahferreira/intercede` on `main` and on pull requests. Read-only, plus writing `*.tflock` lock files in the state bucket.
- `github-actions-intercede-apply`: assumable only from `main`. Power-user access, IAM limited to roles and policies named `intercede-*`, and no changes to the state bucket's configuration.
- `github-actions-intercede-search-eval`: assumable only from pull requests. It may only call `bedrock:InvokeModel` on Titan Text Embeddings v2 (`amazon.titan-embed-text-v2:0`) and Nova Lite (`amazon.nova-lite-v1:0`), both in `us-east-1`, so CI can run the search relevance and moderation evals and nothing else.
- `github-actions-intercede-workload-boundary`: the permissions boundary every role the apply role creates must carry. It blocks IAM and role chaining, so a workload role can never grant more than the apply role already has.

The repository uses GitHub's immutable OIDC subject, so tokens name the owner and repository by id as well as by name: `repo:pahferreira@28626385/intercede@1457058709:<context>`. All three roles trust only that form, so a renamed or recreated repository with the same name can't assume them. Check the prefix with `gh api repos/pahferreira/intercede/actions/oidc/customization/sub`.

## Rules for the stacks CI applies

- Name every IAM role and policy `intercede-*`, and set `permissions_boundary` on each role to `workload_permissions_boundary_arn`. Otherwise `apply` is denied.
- Don't set `environment:` on jobs that assume these roles: it changes the OIDC subject to `repo:pahferreira@28626385/intercede@1457058709:environment:<name>`, which neither role trusts.
- Never use the `pull_request_target` trigger: it runs with the `main` subject and could assume the apply role.
- Never give a `pull_request_target` job `id-token: write`: it runs for pull requests, including from forks, and its token can carry the `pull_request` subject the plan and eval roles trust.
- The plan role is read-only, but that includes Lambda configuration, so PR workflows can read the function's environment (ADR-0010 secrets). Only trusted collaborators should be able to push branches.

## Apply once, locally

CI cannot create the role it would use to run, so a human applies this stack once with their own AWS credentials (an admin of the account):

```sh
cd infra/bootstrap
terraform init
terraform apply
terraform output
```

Record `state_bucket_name`, `plan_role_arn`, `apply_role_arn`, `workload_permissions_boundary_arn` and `eval_role_arn` for CI and the prod stack.

Workflows read the eval role's ARN from the `AWS_EVAL_ROLE_ARN` repository variable. It is a variable, not a secret, since an ARN grants nothing on its own. Set it after each apply that creates or renames the role:

```sh
gh variable set AWS_EVAL_ROLE_ARN -R pahferreira/intercede --body "$(terraform output -raw eval_role_arn)"
```

Or set it under Settings → Secrets and variables → Actions → Variables.

The eval workflow (#133) must configure AWS credentials with `aws-region: us-east-1`, since the role only allows the Titan and Nova Lite model ARNs in `us-east-1`.

This stack keeps its state locally in `terraform.tfstate`, which is gitignored. Keep it somewhere safe; if it is lost, `terraform import` the resources before changing them. The bucket has `prevent_destroy`.

Other stacks use the bucket with native S3 locking:

```hcl
terraform {
  backend "s3" {
    bucket       = "<state_bucket_name>"
    key          = "<stack>/terraform.tfstate"
    region       = "us-east-1"
    use_lockfile = true
  }
}
```

## Checks

```sh
terraform init -backend=false
terraform validate
terraform test
```

`terraform test` runs against a mocked AWS provider and needs no credentials.
