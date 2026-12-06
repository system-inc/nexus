# The standard commands

A steward is a project's own command for its own work, never shipped to its users, built from the checkout it judges or, when the runner says so, from that checkout's base (Inputs, `STEWARD_BUILT_FROM`). It answers five questions, its standard commands, the same way in every project and every language:

```
steward verify      is this change good?
steward measure     how fast is it, on the project's named reference?
steward release     build, sign, package, publish
steward generate    rebuild everything derived, then fail on drift
steward explain     what this project checks and needs; a report in plain words
```

A steward knows its project and nothing about where it runs. A terminal, a continuous integration service and a merge queue run the same command with the same arguments and read the same report (Report.md). What it does is this contract, and how a runner starts it is the entry.

## The entry

Every repository holds an executable file named `steward` at its root, and a runner runs exactly `./steward <command> --report Log [flags]` in the tree it judges, never a spelling of its own. The entry builds the steward offline from the tree it stands in, into scratch outside that tree (`TMPDIR`, or a temporary directory of its own, never the tree, which may be read-only), then `exec`s it with its arguments, so the exit code (Exit codes) and both streams reach the runner unchanged. A toolchain the entry needs and the box lacks is `NotNow` (75), the box's gap, as any other. The entry builds the judge cold, or from a cache written only by `Fill` and `Push`, never from one a step's code can write (Inputs, the cache's trust).

- A Go steward: `go build` of `./command/steward` into scratch, then `exec` the binary. Never `go run`, which turns every failing exit into 1.
- A TypeScript steward: `exec` node on the project's steward entry, with the transpiler's cache off (tsx: `TSX_DISABLE_CACHE=1`) and node's compile cache unset (`NODE_COMPILE_CACHE`), since both live where a step's code can write.

A repository holds its own `./steward` to this with a test (nexus's `source/steward/entry/StewardEntryCheck.ts`, and steward-go's beside it): the entry runs, hands every argument through, hands the exit and both streams through unchanged, and writes nothing in the tree. A person may still run a steward any way they like; only the entry is the contract.

## Every standard command

### Arguments

Run with no arguments, a command does its whole job. A project may add flags of its own to a command (verify's quick tier, say), and none of them may be needed to do the whole job. Every command takes:

- `--report <destination>`: where the report goes. `Log` prints it framed on standard output (Report.md, On a log). A path writes it as plain JSON lines to that file, replacing it. With no `--report`, the report is printed framed when standard output isn't a terminal, and kept back when it is, so a runner always gets it and a person's terminal isn't filled with frames.
- `--help`: what the command does, its steps in the order they run with each one's description (Report.md, Declaration), and every flag it takes, then exit 0, running nothing and writing no report. Given with no command (`steward --help`), it says each command the project holds, the same way.

`verify` also takes `--step <name>`, repeatable, to run only the steps named (verify, Running named steps).

An argument the command doesn't know, a command the project doesn't hold, and a flag that takes a value given none (`--report` alone) are refused (exit 2), naming them, never ignored or defaulted. Beside `--help` they are refused the same way, since help that passed over an argument would tell a person it was taken.

### Inputs

A runner hands a steward what it knows through these variables, and through nothing else. Each is optional; a steward reads only what its command needs, and says in its declaration (explain) which it reads.

| variable             | holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STEWARD_EVENT`      | the run event, why it runs: `Land` (judge a candidate before it lands), `Proof` (judge a candidate for a merge that may never land, printing no `Landing`), `Fill` (judge the base itself, to warm what's kept), `Push` (after a change landed), `Ask` (asked by hand). Absent means `Ask`. An `Ask` of one commit, rather than of a change, names it as `STEWARD_BASE` with no `STEWARD_CANDIDATE`, so the tree judged is the base itself, as on `Fill`, and a steward built from it is built from the base.                                                                                                                                                                            |
| `STEWARD_CANDIDATE`  | the full commit to judge, when it isn't the checkout's own `HEAD`: a merge the runner made, a commit in `STEWARD_HISTORY`'s repository, or the checkout's own when that is unset. The runner copies no tree for it; the steward copies it (Where a candidate is copied). A candidate `STEWARD_HISTORY`'s repository, read whole, doesn't hold is the runner's copy of the history behind, never the change, since the runner names the candidate from its own merge: the run is held, `NotNow` (75), naming the commit. A candidate the checkout's own history doesn't hold, with `STEWARD_HISTORY` unset, or a `STEWARD_HISTORY` that is no repository, is refused (exit 2), naming it. |
| `STEWARD_BASE`       | the full commit the candidate is judged against: the base's tip the runner merged the candidate onto. The runner sets it from the merge it made, never from anything in the candidate's tree. Absent means there is no base, and a step that needs one refuses, naming it, rather than guess one such as `HEAD^`. On `Land` and `Proof` it is the commit the candidate's first parent must be (verify).                                                                                                                                                                                                                                                                                  |
| `STEWARD_HISTORY`    | a directory holding a git repository with the candidate's history, read only. Its objects are read as git reads them, the alternates its `objects/info/alternates` names included (one path a line, read from the objects directory that names it, a quoted line unquoted, each alternate once, at most 6 alternates deep and 64 in all), so a history cloned with `--reference` or `--shared` holds its commits. A history that can't be read, a part of its store or an alternate that is missing, isn't a directory, can't be read, loops or passes a bound, is refused (exit 2), naming why.                                                                                         |
| `STEWARD_TASK`       | the task the change finishes, for a landing's message.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `STEWARD_BASELINE`   | base64 of the JSON the last `Baseline` object held (Report.md), from the run that last landed on the base. Empty means there's none, and a steward says so rather than comparing with nothing. What it holds is read as Report.md reads JSON: one value, valid UTF-8, no key twice in an object and no lone surrogate, so anything else is refused, naming the variable.                                                                                                                                                                                                                                                                                                                 |
| `STEWARD_CACHE`      | a directory the steward may keep across runs on this machine. Absent means nothing is kept, and the run is as correct, only slower.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `STEWARD_ARTIFACTS`  | a directory the runner hands for what a release makes: release writes each Artifact's file there by its name (Report.md, Artifact). Every file written there has an `Artifact` with its sha256, and no file is written without one, so the report and the directory can't disagree; the steward writes nothing else there and never reads it back as input. Absent means nothing is written, and the Artifacts are said in the report alone.                                                                                                                                                                                                                                             |
| `STEWARD_REPLAY`     | whether a step may replay what was kept: `Kept`, and a step may replay what a landed or base run kept, or `None`, and nothing kept is read: no verdict is replayed, `STEWARD_CACHE` is not read, and every unit runs. Absent means `Kept`. Under `None` a run still writes as its run event's rule below says: a `Push` refreshes the kept cache from a cold run, an `Ask` keeps nothing, and a `Land`, `Fill` or `Proof` writes what it made into the content-keyed cache, or its layer for an author outside the project's.                                                                                                                                                            |
| `STEWARD_BUILT_FROM` | which commit the steward itself was built from: `Candidate`, the code it judges, or `Base`, the commit `STEWARD_BASE` names. Absent means `Candidate`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

A steward reads every input once, as it starts, before any step runs, and nothing a step does later moves what it read.

**A steward built from the base.** `STEWARD_BUILT_FROM` is the runner's word about the build it made, never the candidate's: the runner sets it from the commit it actually built the steward from, and replaces any value the job's environment lends, as it does `STEWARD_BASE`. `Base` is refused (exit 2) when `STEWARD_BASE` is absent, since the steward would be built from a commit no input names. Built from the base, the steward's own code and the policy it reads are landed code and trusted, while the candidate's code still runs untrusted inside its steps. A project whose steward must be built from the base, so that a change can't exempt itself, says so in its declaration (Report.md, Declaration, `builtFrom`), and its steward refuses (exit 2) any run of a command with steps whose `STEWARD_BUILT_FROM` isn't `Base`. `explain` judges nothing and is how a runner learns that the project needs a base build, so it is never refused for this. Begin names the commit the steward was built from beside the base (Report.md, Begin), so a reader sees which steward judged.

**Where a candidate is copied.** The runner copies no tree for `STEWARD_CANDIDATE`: the checkout holds the base's tree when the steward is built from the base, and the candidate's when it isn't. The steward copies the candidate's tree itself, once per run and only when a step asks for it, from git's own objects in `STEWARD_HISTORY`'s repository (or the checkout's own when that is unset), with no git program and no network, into the run's own scratch outside the checkout. Every step that asks shares that one tree, and nothing judged is written into the checkout. With no `STEWARD_CANDIDATE`, the tree to judge is the checkout itself. The candidate's tree is the one thing in the run its author wrote, so the copy holds four walls:

1. **Read-only.** No file or directory in the copied tree is writable by the run's accounts, so a step that runs the candidate's code can't change what a later step judges. A step that needs to write copies what it needs into its own scratch.
2. **A link is judged by where it lands.** Links are copied as links, and every read the steward makes in the tree goes through a handle rooted at the tree, so a link pointing out of it reads nothing outside it. A path with a `..` part or an absolute path is refused at the copy (exit 2), naming it, and on a disk that doesn't tell case apart, so are two paths that differ only in case, naming both.
3. **Bounded, and refused in words.** A copy holds at most 200,000 files, 8 GiB in all, paths of at most 4,096 bytes and 128 directories deep; past any bound it is refused (exit 2), naming the bound. Submodules are copied only at the candidate's own gitlinks, from objects the history already holds: a gitlink whose commit isn't there is refused (exit 2), naming the submodule and the commit, and never fetched.
4. **What judges is the base's.** Built from the base, the steward runs nothing in the candidate's tree, its configuration included, unless a step names it as the thing under test, and it reads its steps' settings from the checkout, never from the candidate's copy of them. The set of things a step judges (modules, packages, test lists) is the base's, together with any the candidate adds; one the base names that still exists in the candidate's tree is judged even when the candidate's own configuration drops it.

**A candidate's writes are kept by their content.** Every cache under `STEWARD_CACHE` is keyed by every input it read, so an entry answers only the exact inputs it was made from, and what a run writes is kept, red or green.

- On `Land`, `Fill` and `Proof`, `STEWARD_CACHE` is the kind's shared content-keyed cache, the same folder the runner's verdict-cache program serves.
- On a run whose author is outside the project's authors, it is a layer over that cache instead, served by the program the same way, kept only when the candidate lands (the base, read by the runner from where the base lives, is exactly the commit the run judged) and dropped otherwise.
- On `Ask`, a copy that dies with the run. On `Push`, the kept cache itself.

Keeping a run's writes trusts the authors of the code it ran: any code a step runs can write the cache under a key of its choosing, so a run whose author is outside the project's authors gets the layer, and the steward's own build never reads a cache that code under judgment can write.

Verdicts are apart from the cache: a verdict replayed is one a landed or base run recorded through the runner's recorder, never one a candidate wrote, on any run event.

A steward expects nothing it writes to be there next time, and is as correct on an empty cache as on a warm one.

**A proof lands nothing.** On `Proof` a runner judges `STEWARD_CANDIDATE` against `STEWARD_BASE` for a merge that may never land, and keeps only the verdicts. Every command holds it the same way:

- The `FirstParent` step holds as on `Land` (verify), since the base is the real base.
- No `Landing` is written: a step that asks for one gets an error, as on any run event but `Land` (verify).
- A measurement on a verify never holds back the verdict, as on any verify (verify).
- It never pushes and never writes the base's history. A step of the `Publish` or `Deploy` phase is the one that ships (Steps and their order), so a `Proof` run that would run one is refused (exit 2) before any step runs, naming the step. A step the run won't run, one a run of named steps didn't ask or a dry run's `Publish`, refuses nothing.
- Its `Begin` names the run event (Report.md, Begin, `event`), so no reader mistakes a proof for a land's green.

A variable that is set but can't be read as its grammar says (a run event outside the set, a commit that isn't 40 hex, a baseline that isn't base64 JSON, a directory that isn't one, a replay other than `Kept` or `None`) is refused (exit 2), naming it. It is never read as unset. A project's own facts (a toolchain's root, an installed dependency set) come in variables the project names itself, declared the same way.

### Exit codes

| code | outcome    | means                                                                                                                                                                   |
| ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `Passed`   | the command did its whole job and the project is good by it                                                                                                             |
| 1    | `Failed`   | the command ran and the project is not good by it: a step failed, a measurement regressed past its bound, generated files drifted, a publish failed                     |
| 2    | `Refused`  | the command didn't judge anything: an argument or input it couldn't read, or a request that is wrong whatever machine runs it. It says why in words.                    |
| 75   | `NotNow`   | the machine can't run it now (held, not quiet, a toolchain or module it needs isn't there), and the same run may pass later or on another box. sysexits' `EX_TEMPFAIL`. |
| 124  | `TimedOut` | the command's own deadline passed. coreutils timeout's code.                                                                                                            |

Only 0 is good. Every other code, including one not listed here, reads as not good. The report's `End.outcome` names the same outcome as the exit; where they disagree, the exit wins and the reader says so.

### When a run judges nothing

A run that is refused, held for later or out of time still writes its report, so a runner reads why rather than guessing from silence: `Begin` (and, for `explain`, its `Declaration`), the steps as far as they went, and `End` with its outcome and its `reason` (Report.md, End). Only a command line naming no command, or a command no steward has, writes no report, since `Begin` needs a command; it says why on standard error and exits 2. `--help` given alone names no command and is no refusal: it says the commands and exits 0 (Arguments).

- **Refused before any step:** an argument, an input, or the project's own declaration that doesn't read. No step runs.
- **A step skips itself:** a step may say it doesn't belong to this run, such as a release's `Assemble` on a machine whose stage is the build. It is recorded `Skipped` with its `reason` (Report.md, StepEnded), and the next step runs. A skip judged nothing either, so a run in which no step of the project's own passed or replayed, every one of them skipped by whatever skipped it (the project, a refusal, a run of named steps that didn't ask it, or the steward itself, as a fill's measurements or a dry run's publish), ends `Refused` (2), its `End.reason` saying nothing was judged. On a verify, a step of the `Measure` phase never counts as judging, since a measurement there is awareness and never a gate (verify): a verify whose judging steps all skipped is refused whatever its measurements did. So does a command that holds no step. A run that judged nothing never reads green. The steward's own `FirstParent` step doesn't count, since it judges where the candidate sits, never the project.
- **A step refuses or says not now:** that step judged nothing, so it is recorded `Skipped`, every later step is `Skipped`, and the run ends `Refused` (2) or `NotNow` (75).
- **The deadline passes:** the step running then is recorded `Failed` with a `Failure` naming the deadline, every later step `Skipped`, and the run ends `TimedOut` (124).
- **A step panics or crashes the steward's own code:** that step is `Failed`, with a `Failure` holding what the crash said, never a report cut off with no `End`.

### Fail closed

- A step that didn't run is `Skipped`, never `Passed`. A skipped step is recorded with its `StepEnded`, so the report shows what wasn't judged.
- A fact the steward couldn't read is absent, never a default. A measurement not taken is `Unchanged` or `NotQuiet`, said, never last time's number.
- A step whose verdict is replayed from a kept one names it `Replayed`, and replays only when every input the verdict depends on is the same. With `STEWARD_REPLAY` set to `None` nothing kept may be read, so a step that names its verdict `Replayed` there fails, and so does a unit it names `Replayed`.
- A step that records a `Failure` ends `Failed`, whatever it returns, since a `Failure` says why a step failed and a report never says that of a step it shows as passed.
- A report that doesn't read whole is no report, and the reader says why.

### Steps and their order

A command's work is a sequence of steps, each with its project's own name and a phase from the closed set (Report.md, StepStarted). Steps run in phase order, `Prepare`, `Preflight`, `Build`, `Check`, `Test`, `Measure`, `Package`, `Publish`, `Deploy`, skipping phases a command doesn't use. Within a phase the project orders its own steps.

**Fail fast.** The first failed step ends the command. Every step after it is recorded `Skipped`, with the reason `after the run failed at <step>`, naming the failed step, so a person sees why it didn't run. A step a run of named steps wasn't asked keeps `not asked`. The cheapest refusals go first (`Preflight`), so a change that can't pass learns it in seconds.

**Measure last.** Measurement runs after every step that judges the change (`Preflight`, `Build`, `Check`, `Test`) has passed, never before, so a red run pays nothing for a number it doesn't need, and a number is only ever taken of a change that is otherwise good. Phase order gives this: `Package`, `Publish` and `Deploy` come after `Measure` because they ship what was already judged, not because they judge it.

### Output

Standard output carries one line per step as it ends, its name, outcome and seconds, then the report's frames when they go to the log. Those lines are for people and have no grammar a reader may depend on; the report is what's read. A runner often reads both streams joined into one log, so before a frame the steward ends any line left unfinished on either stream, by a step or by a program a step ran, printing a newline on standard output whenever the last byte written to either wasn't one. A frame always starts its own line. Standard error carries what the step's tools said, so a person reading the log sees why. Every text a steward prints holds paths relative to the project's root, never the machine's own paths.

## The five

### verify

Is this change good? Judges the checkout, or `STEWARD_CANDIDATE` when it's set, through every step the project names: `Preflight`, `Build`, `Check`, `Test`, and `Measure` last, where the project measures on verify. Prints `UnitEnded` for each unit a step ran or replayed, `Finding` for what a check reported, and a `Failure` before every failed step.

On a `Land` run event whose every step passed, it may print one `Landing` object: the tree to land in place of the candidate and its message, when the project changes what lands. A step asks for it, and it is printed after the last step, only once every step passed. A run that asked for a landing in which a step outside the `Measure` phase was skipped prints none and ends `Failed` (1), saying why, since the runner would otherwise land the candidate without the tree its project asked for. Asked for on any other run event, the landing is an error to the step that asked, and a step that returns that error fails. It commits and pushes nothing itself.

**A measurement never holds back a verify.** Performance is awareness, never a gate, so on a verify a step in the `Measure` phase never holds back the verdict or the Landing:

- A `Measure` step that skips (a busy box, say, carrying the last numbers in its `Baseline`) lets the run end `Passed` and land, provided every step that judges the change (`Preflight`, `Build`, `Check`, `Test`) passed. A skip in any of those still holds the Landing, and a run whose judging steps all skipped is still `Refused`.
- A `Measure` step that fails is recorded `Skipped`, its reason `measurement failed: <error>`, with a `Finding` (rule `MeasurementFailed`) holding the error and its lines. No `Failure` is written, so a reader never meets a `Failed` step under a `Passed` run.
- The Landing names each `Measure` step that skipped, with its reason (Report.md, Landing, `measureSkipped`), and the `Baseline` stays the report's one, written by the step that skipped.
- The phase that lets a skip through is the base plan's, held by the runner (Report.md, Taking a landing): a step whose phase differs between the base and the candidate holds the Landing as any skip does.

The `measure` command is unchanged: a busy box is `NotNow` (75), and an error fails it.

On a `Fill` run event it judges the base as it would a candidate, keeps what it warms in `STEWARD_CACHE`, measures nothing and prints no `Landing`.

On a `Land` or `Proof` run event with `STEWARD_BASE` set, the first parent check is a must. The steward runs a step of its own, `FirstParent` in `Preflight`, ahead of the project's own `Preflight` steps and after any `Prepare` step, as phase order says. It reads the candidate (`STEWARD_CANDIDATE`, or the checkout's `HEAD` when that is unset) from git's own files, in `STEWARD_HISTORY`'s repository or the checkout's own when that is unset, and passes when the candidate's first parent is `STEWARD_BASE`. When it isn't, the step fails with a `Failure` naming both commits (exit 1), so a candidate made on anything but the base is never judged as though it were the merge. A candidate it can't read is a refusal (2) that says why, never a pass, except one `STEWARD_HISTORY`'s repository doesn't hold, which holds the run, `NotNow` (75), as Inputs says. On any other run event, or with no base, the step doesn't exist. Every command that runs steps holds it the same way, since any of them may run on `Land` or `Proof`, so the declaration names `FirstParent` first in `Preflight` of each, with a description in the steward's own words, and a project may not give a step of its own that name.

**Running named steps.** `--step <name>`, given once or more, runs only the steps named, so a runner can split one verify across machines. The named steps run in phase order, whatever order they were given in, with fail fast among them, and every other step is recorded `Skipped` with the reason `not asked` (Report.md, StepEnded). A name the verify doesn't hold, its own `FirstParent` included when that step doesn't exist on this run, or a name given twice, is refused (exit 2) before any step runs. Begin names the steps asked (Report.md, Begin, `steps`), so a report of some steps can never read as a whole verify. A verify of some steps prints no `Landing`, and a step that asks for one there gets an error, since a landing speaks for the whole change and a part has judged only some of it.

**Stitching parts.** The parts of one verify are stitched by the runner, never by a part, and the whole passes only when the parts together are exactly the plan:

- The plan is the step list of verify in the declaration the base's own steward prints (explain, built from the base), never a list taken from the parts.
- Each part's `Begin` names the same command, project, commit, base and steward build (`builtFrom`), and names the steps it was asked (`steps`).
- Every planned step passed (`Passed` or `Replayed`) in exactly one part. A step a part records as `Skipped`, `not asked` or otherwise, is never a pass.
- A planned step no part that asked it passed voids the whole, and so does a step two parts were both asked: the stitch is never first wins, and void is never green. A step passes only in a part that asked it.

Report.md, Stitching, says the stitch's verdicts and their order, and every stitcher is tested against each of them.

### measure

How fast is it? Measures the project on its named reference: a machine and a commit the project names, so numbers compare across runs. Runs only on a quiet machine, and exits 75 when it can't get one. Prints a `Metric` for each measurement and one `Baseline` holding what the next run compares against. The project compares each metric by name against what its own last `Baseline` held, handed back in `STEWARD_BASELINE`, since only the project knows what it kept there. A change past a bound the project keeps fails the run, with a `Failure` naming the metric and both numbers.

### release

Build, sign, package, publish. Its steps are `Build`, `Package` and `Publish`, after the project's own `Preflight`, and it prints an `Artifact` for each thing it makes, with its sha256, and for each thing it publishes, with where. With `STEWARD_ARTIFACTS` handed, each thing it makes is also written there by its name, as Inputs says. Publishing can't be taken back, so release refuses (exit 2) before any step unless `--version <version>` names the version it publishes. How a version names its commit (a tag, a manifest) is the project's, so checking that the commit judged is the one that version names is the project's own `Preflight` step, which fails the release when it isn't. `--dry-run` does every step but `Publish`, recorded `Skipped`, and still needs `--version`, since what it packages is named by the version.

**Signing on a box that holds no key.** A runner builds a release on its own boxes with `--dry-run` and keeps signing and publishing with itself, from the Artifacts two builds agree on. So under `--dry-run`, a step that signs and finds no signing key on its box is recorded `Skipped` with its reason (`no signing key on this box`), never `Failed`, and the release goes on. A release whose only skips are its signing and its `Publish` ends `Passed` with its Artifacts: its build steps judged, so it never reads as a run that judged nothing. Without `--dry-run` a release publishes what it signed, so a box that holds no key is the box's gap, `NotNow` (75), never an unsigned publish.

### generate

Rebuild everything derived from the project's sources, then fail on drift. Writes every generated file in place and removes every generated file the generators no longer make, prints a `Finding` (rule `Generated`) for each file whose bytes changed or that was removed, and exits 1 if any did, 0 if none did. A stale generated file left in place would read as one the generators still make, so it counts as drift like a changed one. A drift fails no step, so every generator still runs and the tree is left whole; the run ends `Failed` on its findings alone. Run by hand, it fixes the tree and says what to commit. Run by a runner on a clean checkout, a drift fails the change.

### explain

What does this project check, and what does it need? With no argument, prints the project's declaration: the commands it holds, each command's steps with their phases and descriptions, the toolchains and versions it needs, the inputs it reads, the metrics it measures, the events it declares, whether its steward must be built from the base, and its install. Its report holds one `Declaration` object (Report.md), right after `Begin`. The declaration is for people and for `explain`: a runner that checks a candidate's events takes their declaration from its own trusted description of the job, never from the candidate's steward. What a runner does read from a declaration, the plan a stitch is held to and the install, it reads only from an explain whose steward was built from the base (Begin's `builtFrom` naming the base), and an install from the candidate's own steward is refused.

**The install.** What a box must hold before the job starts for the steward to build and run offline: the toolchains the declaration names, and the module closure the steward derives from the project's own pins (go.mod and go.sum, go.work, `.gitmodules` and the submodules' commits, lockfiles such as pnpm-lock.yaml), each module named with its exact version, and the paths it was derived from. The steward derives it, never a hand-written list, and holds it to its bounds (Report.md, Install) where it is made. The runner reads the install from the base's steward at the ask, before any box is chosen. An install no box can ever meet (a toolchain no box offers, a module system none installs) is refused at the ask, in words. An install a box can meet but hasn't yet, a module not yet in its mirror, is that box's gap: the runner installs it, or the job waits with `NotNow` (75) naming what's missing, before the job starts and never as a failure in the middle of a run. The same holds for a steward that finds a toolchain or module it needs missing as it runs: that is `NotNow` (75), the box's gap, since another box may pass, and `Refused` (2) stays for what the request itself got wrong.

With a report as its argument (a file, or a log holding frames), it reads the report by this contract and says it in plain words: what ran, what failed and why, what was measured, and the command that reruns each failure locally where the report names one. It exits 0 when the report reads whole and 2 when it doesn't, saying why.

## Versions

This is contract version 1. A change to it lands with the tests that hold it and every implementation in the same pull request, and a change to the report's shape with the golden reports that show it. A change a reader of version 1 would misread raises the version, and a reader refuses a version it doesn't know. An optional field is added within version 1, since a reader that doesn't list it refuses an object holding it (`FieldUnknown`) rather than misreading it. Begin's `base`, `builtFrom`, `steps` and `event`, StepEnded's `reason`, and the Declaration's `builtFrom` and `install` are such fields.
