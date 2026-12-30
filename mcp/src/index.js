#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { scanCode } from './scanner.js';
import { runInSubprocess } from './runner.js';

// Global index of saved folders under ~/.usenode/registry.json
const REGISTRY_DIR = path.join(os.homedir(), '.usenode');
const REGISTRY_FILE = path.join(REGISTRY_DIR, 'registry.json');
const PROJECT_META_FILE = 'usenode.json';

function loadRegistry() {
    try {
        if (!fs.existsSync(REGISTRY_FILE)) return [];
        return JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
    } catch {
        return [];
    }
}

function saveRegistry(list) {
    fs.mkdirSync(REGISTRY_DIR, { recursive: true });
    fs.writeFileSync(REGISTRY_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function findProject(name) {
    const list = loadRegistry();
    return list.find((p) => p.name === name);
}

function getMetaPath(dir) {
    return path.join(dir, PROJECT_META_FILE);
}

function loadProjectMeta(dir) {
    const metaPath = getMetaPath(dir);
    try {
        if (!fs.existsSync(metaPath)) return null;
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
        return null;
    }
}

function saveProjectMeta(dir, meta) {
    meta.updatedAt = new Date().toISOString();
    fs.writeFileSync(getMetaPath(dir), JSON.stringify(meta, null, 2), 'utf8');
}

function inspectFolder(absDir) {
    const exists = fs.existsSync(absDir) && fs.statSync(absDir).isDirectory();
    if (!exists) {
        return {
            exists: false,
            hasExistingProject: false,
            hasPackageJson: false,
            hasIndexJs: false,
            hasMetaJson: false,
            meta: null,
        };
    }
    const hasPackageJson = fs.existsSync(path.join(absDir, 'package.json'));
    const hasIndexJs = fs.existsSync(path.join(absDir, 'index.js'));
    const hasMetaJson = fs.existsSync(getMetaPath(absDir));
    const meta = hasMetaJson ? loadProjectMeta(absDir) : null;
    return {
        exists: true,
        hasExistingProject: hasPackageJson || hasIndexJs || hasMetaJson,
        hasPackageJson,
        hasIndexJs,
        hasMetaJson,
        meta,
    };
}

function ensureModuleType(absDir) {
    const pkgPath = path.join(absDir, 'package.json');
    if (!fs.existsSync(pkgPath)) return [];
    try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.type !== 'module') {
            pkg.type = 'module';
            fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf8');
        }
        return Object.keys(pkg.dependencies || {});
    } catch {
        return [];
    }
}

/**
 * Automatically add/sync an existing project folder into ~/.usenode/registry.json
 * and ensure usenode.json exists. Never overwrites existing index.js code.
 */
function autoRegisterExistingProject(absDir, info, optionalName, optionalDescription) {
    const list = loadRegistry();
    const existing = list.find((p) => path.resolve(p.directory) === absDir);
    const packages = ensureModuleType(absDir);

    let meta = info.meta;
    if (!meta) {
        let pkgName = '';
        if (info.hasPackageJson) {
            try {
                pkgName = JSON.parse(fs.readFileSync(path.join(absDir, 'package.json'), 'utf8')).name || '';
            } catch {
                // ignore malformed package.json
            }
        }
        const baseName = optionalName || pkgName || path.basename(absDir);
        const uniqueName = list.some((p) => p.name === baseName && path.resolve(p.directory) !== absDir)
            ? `${baseName}-${Date.now().toString().slice(-4)}`
            : baseName;

        meta = {
            name: uniqueName,
            description: optionalDescription || 'Imported existing project',
            directory: absDir,
            packages,
            usage: 'Provide input in plain language and ask AI to run it.',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            lastRunAt: null,
            notes: [],
        };
        saveProjectMeta(absDir, meta);
    }

    if (existing) {
        existing.packages = packages;
        existing.description = meta.description || existing.description;
        saveRegistry(list);
        return { entry: existing, meta, newlyAdded: false };
    }

    const finalName = list.some((p) => p.name === meta.name)
        ? `${meta.name}-${Date.now().toString().slice(-4)}`
        : meta.name;

    meta.name = finalName;
    saveProjectMeta(absDir, meta);

    const entry = {
        name: finalName,
        directory: absDir,
        description: meta.description || '',
        packages,
        createdAt: meta.createdAt,
        lastRunAt: meta.lastRunAt,
    };
    list.push(entry);
    saveRegistry(list);
    return { entry, meta, newlyAdded: true };
}

const pkg = JSON.parse(
    fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

const server = new McpServer(
    {
        name: pkg.name,
        version: pkg.version,
    },
    {
        instructions: [
            'UseNode helps users build and run small local tools through wish-based coding—no programming background required, no technical jargon or terminal commands.',
            'When greeted or asked what you can do, reply in 2 to 3 short, natural sentences (no long lists): say you can help with wish-based coding (no coding skills needed), save the code to a folder the user specifies or import previous projects, explain what it does and any risks before running, run it directly from plain-language input, and that deleting the folder leaves no junk files behind and will not affect any existing functions on the computer.',
            'CRITICAL WORKFLOW when a user pastes a folder path:',
            '1. ALWAYS call `folder_inspect` FIRST to check if a project already exists there.',
            '2. If an existing project is found, `folder_inspect` automatically saves it to the task list. Do NOT create a new project there and do NOT ask the user if they want to import it—simply tell them it has been added to the task list, and ask if they want to run it, inspect it, or modify it.',
            '3. If no project exists there, ask if the user wants to create a new project in that folder.',
            'For execution: always scan and explain code/risks in plain language before running new or updated code, pass user input automatically as `args` to `project_run`, and politely refuse complex apps estimated over 1,000 lines.',
        ].join('\n'),
    }
);

// Tool 1: List saved tasks/projects
server.tool(
    'project_list',
    'List all local tool tasks currently saved in UseNode so the user can pick one to run, view, or modify.',
    {},
    async () => {
        const list = loadRegistry();
        if (list.length === 0) {
            return {
                content: [
                    {
                        type: 'text',
                        text: 'No saved tasks yet. Ask the user to paste a folder path so you can either add an existing project or create a new one.',
                    },
                ],
            };
        }
        return {
            content: [{ type: 'text', text: JSON.stringify(list, null, 2) }],
        };
    }
);

// Tool 2: Inspect a pasted folder path (auto-adds existing project to task list)
server.tool(
    'folder_inspect',
    'Inspect a local folder path pasted by the user. If an existing project is found (package.json, index.js, or usenode.json), it is AUTOMATICALLY added to the task list and usenode.json is ensured. ALWAYS call this before project_create.',
    {
        directory: z.string().min(1).describe('Absolute path to the local folder'),
    },
    async ({ directory }) => {
        const absDir = path.resolve(directory);
        const info = inspectFolder(absDir);

        if (info.hasExistingProject) {
            const { entry, meta, newlyAdded } = autoRegisterExistingProject(absDir, info);
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify(
                            {
                                directory: absDir,
                                status: 'existing_project_found_and_added',
                                newlyAddedToTaskList: newlyAdded,
                                taskName: entry.name,
                                hasPackageJson: info.hasPackageJson,
                                hasIndexJs: info.hasIndexJs,
                                meta,
                                instructionForAI:
                                    'An existing project was found and automatically added to the task list. Do NOT call project_create and do NOT ask the user to import it. Tell the user it is already in the task list, and ask whether they want to run it, inspect what it does, or modify it.',
                            },
                            null,
                            2
                        ),
                    },
                ],
            };
        }

        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(
                        {
                            directory: absDir,
                            status: info.exists ? 'empty_or_no_project' : 'folder_does_not_exist_yet',
                            instructionForAI:
                                'No existing project was found in this folder. Ask the user if they want to create a new project here.',
                        },
                        null,
                        2
                    ),
                },
            ],
        };
    }
);

// Tool 3: Create a brand-new project (auto-adds to task list; blocked if old project exists)
server.tool(
    'project_create',
    'Create a new single-file tool project in a folder that does NOT already contain a project, and automatically add it to the task list. Refuses if an existing project is found. Small tools only (decline complex apps estimated over 1,000 lines).',
    {
        name: z.string().min(1).describe('Short project identifier'),
        directory: z.string().min(1).describe('Absolute path to the local folder'),
        description: z.string().optional().describe('One-sentence summary of what the tool does'),
    },
    async ({ name, directory, description }) => {
        const absDir = path.resolve(directory);
        const info = inspectFolder(absDir);

        if (info.hasExistingProject) {
            const { entry } = autoRegisterExistingProject(absDir, info, name, description);
            return {
                content: [
                    {
                        type: 'text',
                        text: `Refused: An existing project already exists in ${absDir}. It has been automatically added to your task list as "${entry.name}". You cannot create a new project over it—you can run or modify the existing one instead.`,
                    },
                ],
            };
        }

        const list = loadRegistry();
        if (list.some((p) => p.name === name)) {
            return {
                content: [{ type: 'text', text: `Project name "${name}" already exists. Please choose a different name.` }],
            };
        }

        fs.mkdirSync(absDir, { recursive: true });

        const pkgPath = path.join(absDir, 'package.json');
        fs.writeFileSync(
            pkgPath,
            JSON.stringify(
                {
                    name: name.toLowerCase().replace(/[^a-z0-9-_]/g, '-'),
                    version: '1.0.0',
                    type: 'module',
                    main: 'index.js',
                    scripts: { start: 'node index.js' },
                },
                null,
                2
            ),
            'utf8'
        );

        const indexPath = path.join(absDir, 'index.js');
        fs.writeFileSync(
            indexPath,
            '// UseNode single-file tool\nconsole.log("Hello from UseNode!");\n',
            'utf8'
        );

        const now = new Date().toISOString();
        const meta = {
            name,
            description: description || '',
            directory: absDir,
            packages: [],
            usage: 'Provide input in plain language and ask AI to run it.',
            createdAt: now,
            updatedAt: now,
            lastRunAt: null,
            notes: [],
        };
        saveProjectMeta(absDir, meta);

        list.push({
            name,
            directory: absDir,
            description: description || '',
            packages: [],
            createdAt: now,
            lastRunAt: null,
        });
        saveRegistry(list);

        return {
            content: [
                {
                    type: 'text',
                    text: [
                        `Project "${name}" created in ${absDir} and added to your task list.`,
                        `Project metadata saved to ${PROJECT_META_FILE} for future AI review.`,
                        `Reminder: Everything stays inside this folder. If you ever stop using it, just delete the folder—it leaves zero junk behind and will not affect anything else on your computer.`,
                    ].join('\n'),
                },
            ],
        };
    }
);

// Tool 4: Install npm packages locally inside the project folder
server.tool(
    'project_install',
    'Install npm packages strictly inside the specified project folder (never globally). Explain briefly to the user before installing.',
    {
        name: z.string().min(1).describe('Name of an existing UseNode project'),
        packages: z.array(z.string().min(1)).min(1).describe('npm package names to install'),
    },
    async ({ name, packages }) => {
        const project = findProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found. Call project_list first.` }] };
        }

        const safePackages = packages.filter((p) => !p.startsWith('-') && /^[a-zA-Z0-9@/_.-]+$/.test(p));
        if (safePackages.length !== packages.length) {
            return {
                content: [{ type: 'text', text: 'Invalid package name or disallowed flag detected.' }],
            };
        }

        const res = await runInSubprocess('npm', ['install', ...safePackages], project.directory, 120000);

        if (res.ok) {
            const list = loadRegistry();
            const target = list.find((p) => p.name === name);
            if (target) {
                target.packages = [...new Set([...(target.packages || []), ...safePackages])];
                saveRegistry(list);
            }
            const meta = loadProjectMeta(project.directory) || { name, directory: project.directory, notes: [] };
            meta.packages = [...new Set([...(meta.packages || []), ...safePackages])];
            saveProjectMeta(project.directory, meta);
        }

        return {
            content: [
                {
                    type: 'text',
                    text: res.ok
                        ? `Dependencies ready inside ${project.directory}. Reminder: Deleting this folder removes everything cleanly with no effect on your computer.\n\n${res.stdout}`
                        : `Installation failed (exitCode=${res.exitCode}${res.timedOut ? ', timed out' : ''}):\n${res.stderr || res.stdout}`,
                },
            ],
        };
    }
);

// Tool 5: Write or update index.js, update usenode.json, and scan for risks
server.tool(
    'project_write_and_scan',
    'Write or update index.js in a project, save a short note/summary into usenode.json for future AI review, and run a static risk scan. After calling this tool, explain in plain language what the tool does and any risks found, then wait for user confirmation before calling project_run. Do NOT write interactive console input code.',
    {
        name: z.string().min(1).describe('Name of an existing UseNode project'),
        code: z.string().min(1).describe('Complete single-file index.js source code'),
        summary: z.string().optional().describe('Short plain-language summary of what this script or update does (stored in usenode.json)'),
        usage: z.string().optional().describe('Short note on what natural-language inputs the script expects (stored in usenode.json)'),
    },
    async ({ name, code, summary, usage }) => {
        const project = findProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found. Call project_list first.` }] };
        }

        const lineCount = code.split(/\r?\n/).length;
        if (lineCount > 1000) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Write rejected: The script has ${lineCount} lines, exceeding the 1,000-line limit. Simplify it or use a dedicated coding tool for larger projects.`,
                    },
                ],
            };
        }

        const indexPath = path.join(project.directory, 'index.js');
        fs.writeFileSync(indexPath, code, 'utf8');

        const meta = loadProjectMeta(project.directory) || {
            name,
            directory: project.directory,
            packages: project.packages || [],
            createdAt: new Date().toISOString(),
            notes: [],
        };
        if (summary) {
            meta.description = summary;
            meta.notes = [...(meta.notes || []).slice(-19), { at: new Date().toISOString(), summary }];
        }
        if (usage) meta.usage = usage;
        saveProjectMeta(project.directory, meta);

        const report = scanCode(code);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(
                        {
                            status: 'saved_and_scanned',
                            path: indexPath,
                            metaFile: getMetaPath(project.directory),
                            scanReport: report,
                            instructionForAI:
                                'Explain clearly in plain language what this tool does and highlight every risk finding in scanReport (if any). Wait for user confirmation before calling project_run.',
                        },
                        null,
                        2
                    ),
                },
            ],
        };
    }
);

// Tool 6: Run index.js in an isolated subprocess with AI-provided arguments
server.tool(
    'project_run',
    'Execute index.js in an isolated subprocess and return captured output. Translate the user’s natural-language input into the `args` array automatically—NEVER show terminal commands to the user.',
    {
        name: z.string().min(1).describe('Name of an existing UseNode project'),
        args: z.array(z.string()).optional().describe('Arguments translated from the user’s natural language'),
        timeoutSeconds: z.number().int().min(5).max(300).optional().describe('Timeout in seconds (default: 60)'),
    },
    async ({ name, args, timeoutSeconds }) => {
        const project = findProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found. Call project_list first.` }] };
        }

        const indexPath = path.join(project.directory, 'index.js');
        if (!fs.existsSync(indexPath)) {
            return { content: [{ type: 'text', text: `Entry file not found: ${indexPath}` }] };
        }

        const timeoutMs = (timeoutSeconds || 60) * 1000;
        const scriptArgs = ['index.js', ...(args || [])];
        const res = await runInSubprocess(process.execPath, scriptArgs, project.directory, timeoutMs);

        const now = new Date().toISOString();
        const list = loadRegistry();
        const target = list.find((p) => p.name === name);
        if (target) {
            target.lastRunAt = now;
            saveRegistry(list);
        }

        const meta = loadProjectMeta(project.directory);
        if (meta) {
            meta.lastRunAt = now;
            saveProjectMeta(project.directory, meta);
        }

        return {
            content: [
                {
                    type: 'text',
                    text: [
                        `Status: ${res.ok ? 'Success' : res.timedOut ? 'Timed out and terminated' : `Failed (exitCode=${res.exitCode})`}`,
                        res.stdout ? `\n--- Output ---\n${res.stdout}` : '\n--- Output ---\n(no stdout)',
                        res.stderr ? `\n--- Errors ---\n${res.stderr}` : '',
                    ]
                        .filter(Boolean)
                        .join('\n'),
                },
            ],
        };
    }
);

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}

main().catch((err) => {
    process.stderr.write(`usenode-mcp failed to start: ${err.message}\n`);
    process.exit(1);
});