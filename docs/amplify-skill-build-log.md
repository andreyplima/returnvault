# Amplify skill build log

On December 31, 2026, Claude Code rebuilt the ReturnVault backend with the `aws-amplify` skill from the AWS Agent Toolkit. This log says what the skill guided, what was carried over, and how the result was checked.

The first version of ReturnVault was made without the skill. This rebuild replaced all of `amplify/`. The website in `src/` was not rebuilt.

## How it was done

1. Installed the skill (`npx skills add awslabs/agent-plugins --skill aws-amplify`) and read its Gen 2 backend references.
2. Wrote down what the backend must keep doing: the data models, the three operations the website calls, the limits, and the tests.
3. Ran the skill's scaffold command, `npm create amplify@latest`, in an empty project and started `amplify/` from its files.
4. Wrote each resource and function again, following the references below.
5. Built the old and the new backend into CloudFormation templates and compared them.

## What the skill guided

| Skill reference | What it led to |
| --- | --- |
| `gen2-scaffolding.md` | `amplify/package.json` with `"type": "module"`, which the first version lacked. Without it the backend stopped with "Cannot find module" on Node 22 |
| `gen2-functions-apis.md` | A function that answers an API call must not have direct access to the data tables. The old reminder function did both jobs, so it is now two: `send-reminder-email` answers the app and can't reach the tables, and `send-reminders` runs only on a schedule |
| `gen2-functions.md` | The runtime is set on every function, the key uses `secret()`, permissions use resource references, and `resourceGroupName: "data"` is on the one function that works on data tables |
| `gen2-data-schema.md` | Owner-only models, a `userPool` default, signed-in access on each operation, and an exported `Schema`. The letter and email functions now take their argument types from it |
| `gen2-auth-backend.md` | Visitors without an account get no AWS credentials |
| `gen2-storage.md` | One private folder per person, with `{entity_id}` last in the path |
| `gen2-cdk-geo-pubsub.md` | The daily limits keep their own uniquely named stack |

## Where the skill's first suggestion did not fit

- **Typed environment modules (`$amplify/env/...`).** They exist only after a publish, and the website build checks this folder without them. The skill's fallback, `process.env`, is used in one file: `functions/shared/settings.ts`.
- **Function access inside `defineStorage`.** With the bucket name also passed to the function, the storage and function stacks depended on each other, which would make a publish fail. The template check found it. The access is granted in `custom/permissions.ts` instead, by folder.

## Fewer permissions than before

- The scheduled reminder run can use only the four table actions it needs. Before, it had full read and write access to two tables.
- Permission to call Amazon Bedrock exists only while the Bedrock backup is on. It is off.
- Permission to send email exists only while a sender is set. None is.

## Carried over, not reinvented

The AI prompts, the photo resizing code, and the code that safely opens brand websites moved over nearly word for word, because they were already tested. The reminder rules and store policies are in `src/lib/` and did not change.

## Small changes in behavior

- `REMINDER_DEFAULT_LEAD_DAYS` now reaches the reminder functions. Before, setting it had no effect.
- When a brand's website lists the same registration page twice, the AI sees it once.
- The scheduled run stops if its log table is missing, instead of sending emails without a record.

## Checks

- **The project's tests:** 61 existed before the rebuild. 58 passed with no edits. The other 3 call the reminder email on request, so they now call the new function, with the same expected results. One new test checks the time zone of the schedule.
- **Old against new:** both versions got the same made-up inputs: 600 reminder runs, 300 emails on request, 4,000 receipts, 1,500 AI function calls, 200 searches of a brand website, and 12 photos. Results matched, apart from the repeated links described above.
- **Templates:** the user accounts, all five data tables, the usage counters, and the photo bucket are identical in the old and new templates. Nothing is removed. One function and its role are added. No stack depends on another in a circle.

The checks above ran without an AWS account.

- **A temporary copy on AWS, December 31, 2026:** the whole backend was published as a separate Amplify sandbox with Node 22, checked, and deleted. The publish finished with no failed resource. Visitors without an account were refused. Saving, listing, changing and deleting an item worked. The three operations reached their functions, and each function refused a call from someone not signed in. The daily limits counted every AI call. The scheduled run read the tables and finished.
- **Not covered by the copy:** it had no OpenAI key, so OpenAI refused its requests, and no person signed in to it. The copy was a fresh start, not an update of the live backend.

## Left for later

- The Amplify build warns that owners can hand their own records to another account. Blocking that changes how records are saved, so it needs a test on a published backend first.
