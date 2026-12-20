# Team access: how teammates use and help run Last Warm Mile

There are three kinds of access. Most teammates only need the first.

## 1. Use the app (everyone): just a link
- Open the **AppUrl** printed by `scripts/deploy.sh` (`https://main.<id>.amplifyapp.com`, also in the CloudFormation
  stack outputs). It works on phones and laptops; no install, no AWS account.
- **Reporting** needs no account.
- **Volunteering:** click **Volunteer sign in** → **Sign up** with email + password → enter the emailed code →
  **Profile** → set a display name. The account starts **unverified** (can browse approximate locations, can't claim).

## 2. Verify teammates as volunteers or coordinators (the project owner, or a coordinator with console access)
AWS console → region **Asia Pacific (Mumbai)** → **Cognito** → **User pools** → **last-warm-mile** → **Users** →
the teammate's email → **Add user to group** → `volunteers` (can claim/deliver, sees exact locations) or `coordinators`.
The teammate then **signs out and in again**.

**Easier, once you have one coordinator:** the `coordinators` group is set only in the console (above), but after that,
any coordinator can verify or unverify volunteers in the app: **Coordinator** tab → **Volunteers** → **Verify** (D-035).
The person's app picks up the change at their next sign-in, or within about an hour.

**Alert emails (Phase 6):** coordinators can get an email when a critical request waits 30+ minutes unclaimed or a
claim is stuck for 2+ hours. The owner runs `bash scripts/subscribe-alerts.sh their@email` once per person (or SNS
console → topic `AlertTopic` → Create subscription → Email), and that person clicks the confirmation link.

Cognito's built-in email sender allows about **50 emails/day** (sign-up codes, resets). Fine for a team; switch to SES
before a large public volunteer drive.

### Optional: let a teammate verify volunteers without full AWS access
IAM Identity Center → **Permission sets** → **Create** → **Custom** → inline policy below (replace the account id;
the user pool id is in the stack outputs) → assign it to the teammate's Identity Center user on this account.
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["cognito-idp:ListUserPools"], "Resource": "*" },
    {
      "Effect": "Allow",
      "Action": [
        "cognito-idp:DescribeUserPool", "cognito-idp:ListUsers", "cognito-idp:AdminGetUser",
        "cognito-idp:ListGroups", "cognito-idp:AdminListGroupsForUser",
        "cognito-idp:AdminAddUserToGroup", "cognito-idp:AdminRemoveUserFromGroup", "cognito-idp:ListUsersInGroup"
      ],
      "Resource": "arn:aws:cognito-idp:ap-south-1:<ACCOUNT_ID>:userpool/<USER_POOL_ID>"
    }
  ]
}
```

## 3. Work on the code (developers)
- GitHub: the repo owner adds them under **Settings → Collaborators** on `Chinnu-1217/last-warm-mile`.
- Local development needs **no AWS access**: `npm install`, `npm run dev:api`, `npm run dev:web` (simulated DEV
  volunteers, in-memory data). See the [README](../README.md) and [TESTING.md](../TESTING.md).
- Deploying needs AWS access in this account (Identity Center user with a deploy permission set). Keep the number of
  people who can deploy small. Run `bash scripts/deploy.sh` (full) or `bash scripts/deploy-frontend.sh` (frontend only).
- Deployment prerequisites: Node 22+, AWS CLI v2 and AWS SAM CLI, signed in to this account (`aws configure` or
  `aws sso login`; check with `aws sts get-caller-identity`), region `ap-south-1`. Stop any local `npm run dev:*` first:
  on Windows they lock files and make `npm ci` fail.
- If SAM reports "No changes to deploy", the backend is already current and the script stops before the frontend step.
  Run `bash scripts/deploy-frontend.sh` to publish frontend changes.
- Bedrock extraction needs the model switched on once by an admin in the Bedrock console (ap-south-1), and the account
  must allow Anthropic models. Without it, reports use the rule-based parser. See [PRE_DEPLOY_AUDIT.md](PRE_DEPLOY_AUDIT.md) §5.
