# Coordinator Dashboard: start here

We extend the coordinator dashboard that already exists. The frontend and the backend are built at the same time, by different people. Both follow one agreement, the **API contract**. The frontend builds with sample data. The backend builds the real version of the same functions. Then we connect them.

You need about 5 minutes for this page. The long files are mostly for your AI agent.

## How we work together

```mermaid
flowchart LR
  F["Frontend: existing components, extended"] -->|"calls"| C["API contract: list of functions"]
  C -->|"now"| S["Sample data"]
  C -->|"later"| B["Backend: real data"]
```

The API contract is a list of functions, for example "give me this college's dashboard" or "assign this reviewer". For each one it says what you send, what you get back, and what can go wrong.

**Example: assigning a reviewer**

1. A coordinator clicks "Assign" on a book card.
2. Your component calls `assignReviewer` from the contract.
3. The function checks the rules. If the reviewer's college pays and its approval is not confirmed, it returns an error.
4. Your component shows the error, or the updated card.

Today step 3 runs on sample data on your computer. Later it runs on the real database. Steps 1, 2 and 4 are yours, and they stay the same.

## Three rules

1. **One dashboard.** Everything happens in `/coordinator`. The only other page is the report page that exists today.
2. **Reuse before you build.** The submit form, the book card, the tabs, the report and the reviewer cards exist. "Existing code to reuse" in the contract lists each one and what changes.
3. **Never break what works.** Authors and reviewers use these components today. Every change to a shared component is an optional prop.

## Who does what

| | Frontend | Kang (backend) |
|---|---|---|
| Components and their design | Extends | Reviews against the stories |
| API contract and sample data | Reads; reports what is missing | Writes and changes |
| Database, permissions, real functions, automatic emails, report and console data | | Builds |
| Connecting the two | Tests the screens | Switches from sample data to real |

## Steps

1. **See the product.** Click through the [prototype](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz). It runs the real components from this repository with the contract's sample data. Choose a story and try what it suggests.
2. **Know the scope.** Read the [PRD](https://app.notion.com/p/412cd7e166ab8116a22dd6a4a81d0639).
3. **Set up.** Follow "Setup" and "First change" in [frontend-instructions.md](frontend-instructions.md). You finish with sample data in the real dashboard on your computer.
4. **Build one part.** Open its [stories](https://app.notion.com/p/801124f0820e421a9bbb7261c0533293). Give your AI agent the prompt below.
5. **Check it.** Go through "Done when" in each story of that part, and "Every part" in the instructions.
6. **Open a pull request** for that part. Then take the next one.
7. **Connect.** When the backend is ready, Kang switches one file, `lib/coordinator/index.ts`. We test together.

## Files

| File | Open it when | Reader |
|---|---|---|
| This page | You start | You |
| [Prototype](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz) | You want to see a screen or try a rule | You |
| [PRD](https://app.notion.com/p/412cd7e166ab8116a22dd6a4a81d0639) | You want to know what is in and out | You |
| [Stories](https://app.notion.com/p/801124f0820e421a9bbb7261c0533293) | You build or check a part | You and your AI agent |
| [frontend-instructions.md](frontend-instructions.md) | You set up, build and open a pull request | You and your AI agent |
| [api-contract.md](api-contract.md) | You need a function, a status, an error, or the component to reuse | Your AI agent |
| [types.ts](../../lib/coordinator/types.ts) | You need the exact name of a field | Your AI agent |
| [api.ts](../../lib/coordinator/api.ts) | You need the exact inputs of a function | Your AI agent |
| `lib/coordinator/mock/` | Never, unless you are curious: the sample data and rules | Nobody |
| `tests/coordinator/` | Never: they check the contract | Nobody |

## What is fixed and what is yours

- **Fixed** Functions, fields, statuses, error rules, what each person may see, one dashboard, the reused components.
- **Yours** How a card, dialog or table looks inside that, and the wording of labels. The prototype's details are a reference.

## Prompt for your AI agent

Replace the parts in brackets.

```text
Read docs/coordinator/README.md, docs/coordinator/frontend-instructions.md,
docs/coordinator/api-contract.md and lib/coordinator/types.ts first.
Then read the existing components named in "Existing code to reuse".

Build this part: [part].
Stories and acceptance criteria: [paste the story pages].

Extend the existing components with optional props. Do not create a new page or a second
version of a component. Authors and reviewers must see no change.
Use only getCoordinatorApi(). Do not edit lib/coordinator, docs/coordinator or tests/coordinator.
If something is missing or unclear, stop and list it. Do not guess.
Before you finish, check every "Done when" line and say how you checked it.
```

## When something is missing

1. Stop. Do not add a field or work around it.
2. Send Kang three lines: the part, what you need, and why.
3. Kang changes the contract and the sample data together.
4. Pull the branch and continue.

The same goes for a rule that seems wrong. One agreed change is cheaper than two versions of the same rule.
