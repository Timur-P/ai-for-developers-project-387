import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const journalTitle = 'Журнал регулярных аудитов'
const journalMarker = '<!-- audit-journal: call-calendar -->'
const demoFingerprint = 'audit-demo-lcp-home-v1'

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function pageIdentity(value, fallback) {
  const url = new URL(value || fallback)
  const pagePath = url.pathname.replace(/\/+$/, '') || '/'
  return {
    application: url.host.toLowerCase(),
    path: pagePath,
    url: `${url.origin}${pagePath}`,
  }
}

function realFingerprint(application, pagePath, auditId) {
  const input = `${application}|${pagePath}|${auditId}`
  return {
    input,
    fingerprint: `lh-${createHash('sha256').update(input).digest('hex').slice(0, 24)}`,
  }
}

function origin(mode, appUrl) {
  if (mode === 'demo') {
    return {
      mode,
      artificial: true,
      notice:
        'Искусственный учебный пример, а не подтверждённый дефект приложения.',
      application: 'demo.call-calendar.local',
    }
  }
  return {
    mode,
    artificial: false,
    notice: 'Отчёт получен обращением Lighthouse к APP_URL.',
    application: new URL(appUrl).host.toLowerCase(),
    appUrl,
  }
}

function normalize(outputDir) {
  const mode = process.env.AUDIT_MODE
  const appUrl = process.env.APP_URL || ''
  if (!['demo', 'real'].includes(mode)) {
    throw new Error('AUDIT_MODE must be demo or real')
  }

  const reportPath = path.join(outputDir, 'lighthouse.json')
  const errorPath = path.join(outputDir, 'lighthouse-error.txt')
  const reportOrigin = origin(mode, appUrl)
  const base = {
    schemaVersion: 1,
    repository: process.env.REPOSITORY,
    runUrl: process.env.RUN_URL,
    runAttempt: process.env.RUN_ATTEMPT,
    artifactName: process.env.ARTIFACT_NAME,
    generatedAt: new Date().toISOString(),
    origin: reportOrigin,
  }
  writeFileSync(
    path.join(outputDir, 'journal-body.md'),
    `${journalMarker}\n\nСлужебный журнал регулярных аудитов приложения. Каждый запуск добавляет отдельную запись с режимом, итогом, ссылками на Actions run и задачи.\n`,
  )

  if (!existsSync(reportPath)) {
    const error = existsSync(errorPath)
      ? readFileSync(errorPath, 'utf8').trim()
      : 'Lighthouse JSON was not created.'
    const normalized = {
      ...base,
      status: 'no_data',
      notice:
        'Нет данных: приложение недоступно или Lighthouse не смог получить отчёт. Это не означает отсутствие дефектов.',
      collectionError: error,
      findings: [],
    }
    writeJson(path.join(outputDir, 'normalized-report.json'), normalized)
    writeJson(path.join(outputDir, 'fingerprints.json'), [])
    writeFileSync(
      path.join(outputDir, 'summary.md'),
      `# Регулярный аудит\n\n- Режим: ${mode}\n- Результат: нет данных\n- Приложение: ${appUrl}\n- Run: ${process.env.RUN_URL}\n\nНедоступность приложения не означает отсутствие дефектов.\n`,
    )
    return
  }

  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  if (mode === 'demo' && report.demo !== true) {
    throw new Error(
      'Demo mode requires an explicitly marked educational fixture',
    )
  }
  const identity = pageIdentity(
    report.finalUrl || report.requestedUrl,
    mode === 'demo' ? 'https://demo.call-calendar.local/' : appUrl,
  )
  const findings = Object.values(report.audits || {})
    .filter(
      (audit) =>
        audit &&
        audit.score !== null &&
        audit.score < 0.9 &&
        ['numeric', 'binary'].includes(audit.scoreDisplayMode),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((audit) => {
      const stable =
        mode === 'demo'
          ? {
              input: 'fixed educational LCP finding',
              fingerprint: demoFingerprint,
            }
          : realFingerprint(identity.application, identity.path, audit.id)
      return {
        auditId: audit.id,
        title: audit.title,
        description: audit.description,
        application: identity.application,
        path: identity.path,
        pageUrl: identity.url,
        fingerprint: stable.fingerprint,
        fingerprintInput: stable.input,
        score: audit.score,
        displayValue: audit.displayValue || null,
        numericValue: audit.numericValue ?? null,
        numericUnit: audit.numericUnit || null,
        details: audit.details || null,
        educational: mode === 'demo',
      }
    })

  const status = findings.length ? 'findings' : 'no_findings'
  const normalized = {
    ...base,
    status,
    notice:
      status === 'no_findings'
        ? 'Находок по настроенным порогам Lighthouse нет.'
        : 'Обнаружены нормализованные находки.',
    lighthouseVersion: report.lighthouseVersion,
    fetchTime: report.fetchTime,
    performanceScore: report.categories?.performance?.score ?? null,
    findings,
  }
  writeJson(path.join(outputDir, 'normalized-report.json'), normalized)
  writeJson(
    path.join(outputDir, 'fingerprints.json'),
    findings.map(
      ({
        auditId,
        application,
        path: pagePath,
        fingerprint,
        fingerprintInput,
      }) => ({
        auditId,
        application,
        path: pagePath,
        fingerprint,
        fingerprintInput,
      }),
    ),
  )
  const summary = [
    '# Регулярный аудит',
    '',
    `- Режим: ${mode}`,
    `- Происхождение: ${reportOrigin.notice}`,
    `- Приложение/страница: ${identity.url}`,
    `- Результат: ${status === 'findings' ? `${findings.length} находок` : 'находок нет'}`,
    `- Run: ${process.env.RUN_URL}`,
    '',
  ]
  for (const finding of findings) {
    summary.push(
      `## ${finding.title}`,
      '',
      `- Audit ID: ${finding.auditId}`,
      `- Fingerprint: \`${finding.fingerprint}\``,
      `- Score: ${finding.score}`,
      `- Значение: ${finding.displayValue || finding.numericValue || 'n/a'}`,
      `- Учебная находка: ${finding.educational ? 'да, искусственный пример' : 'нет'}`,
      '',
    )
  }
  writeFileSync(path.join(outputDir, 'summary.md'), `${summary.join('\n')}\n`)
}

function matchIssues(outputDir) {
  const issues = JSON.parse(
    readFileSync(path.join(outputDir, 'issues-before.json'), 'utf8'),
  )
  const report = JSON.parse(
    readFileSync(path.join(outputDir, 'normalized-report.json'), 'utf8'),
  )
  const journal = issues.find(
    (issue) =>
      issue.title === journalTitle && issue.body?.includes(journalMarker),
  )
  if (journal) {
    writeJson(path.join(outputDir, 'journal.json'), {
      number: journal.number,
      url: journal.url,
      state: journal.state,
      title: journal.title,
    })
  }

  for (const finding of report.findings) {
    const marker = `<!-- audit-fingerprint: ${finding.fingerprint} -->`
    const matches = issues
      .filter((issue) => issue.body?.includes(marker))
      .sort((left, right) => left.number - right.number)
    if (matches.length) {
      finding.existingIssue = {
        number: matches[0].number,
        url: matches[0].url,
        state: matches[0].state,
        title: matches[0].title,
      }
      finding.duplicateIssueUrls = matches.slice(1).map((issue) => issue.url)
    }
  }
  writeJson(path.join(outputDir, 'normalized-report.json'), report)
}

const [command, outputDir] = process.argv.slice(2)
if (!outputDir) {
  throw new Error(
    'Usage: node kimi-audit-report.mjs normalize|match <output-directory>',
  )
}
if (command === 'normalize') normalize(outputDir)
else if (command === 'match') matchIssues(outputDir)
else throw new Error(`Unknown command: ${command}`)
