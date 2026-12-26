import { resolve } from 'node:path';
import ts from 'typescript';

/**
 * Reads, with the TypeScript compiler, every finance response the web app reads: the route of
 * each `api.get/post/put/patch` call under `apps/web/src` and the type the web gives its answer.
 * The web types are the list the API is checked against, so there is no second copy to drift.
 */
const WEB = resolve(__dirname, '../../../../web');

export interface WebCall {
  /** `GET /finance/bills/:id/variance`: parameters as `:id`, query string removed. */
  route: string;
  type: ts.Type;
  typeText: string;
  file: string;
}

export interface WebProgram {
  checker: ts.TypeChecker;
  calls: WebCall[];
  /** Calls whose route is not written at the call: the test names them. */
  dynamic: Array<Omit<WebCall, 'route'> & { method: string }>;
}

/** The path of a URL written as a string or template; a substitution that is not a segment starts the query. */
function pathOf(node: ts.Expression): string | null {
  if (ts.isStringLiteralLike(node)) return node.text.split('?')[0]!;
  if (ts.isConditionalExpression(node)) return pathOf(node.whenTrue) ?? pathOf(node.whenFalse);
  if (!ts.isTemplateExpression(node)) return null;
  let path = node.head.text;
  for (const span of node.templateSpans) {
    if (path.includes('?') || !path.endsWith('/')) break;
    path += `:id${span.literal.text}`;
  }
  return path.split('?')[0]!;
}

export function readWebCalls(): WebProgram {
  const config = ts.parseJsonConfigFileContent(
    ts.readConfigFile(resolve(WEB, 'tsconfig.json'), (path) => ts.sys.readFile(path)).config,
    ts.sys,
    WEB,
  );
  const sources = config.fileNames.filter((f) => /\/src\/(modules\/finance|lib)\//.test(f) && !/\.test\.tsx?$/.test(f));
  const program = ts.createProgram(config.fileNames, config.options);
  const checker = program.getTypeChecker();
  const calls: WebCall[] = [];
  const dynamic: WebProgram['dynamic'] = [];

  for (const fileName of sources) {
    const source = program.getSourceFile(fileName);
    if (!source) throw new Error(`not in the web program: ${fileName}`);
    const file = fileName.slice(fileName.indexOf('/src/') + 5);
    const visit = (node: ts.Node): void => {
      ts.forEachChild(node, visit);
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
      if (node.expression.expression.getText(source) !== 'api') return;
      const method = node.expression.name.text;
      if (!['get', 'post', 'put', 'patch'].includes(method)) return;
      const signature = checker.getResolvedSignature(node);
      const type = signature && checker.getAwaitedType(checker.getReturnTypeOfSignature(signature));
      // An answer the web does not read has no type to check.
      if (!type || type.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Void)) return;
      const path = node.arguments[0] ? pathOf(node.arguments[0]) : null;
      const call = { type, typeText: checker.typeToString(type), file };
      if (path === null) dynamic.push({ ...call, method: method.toUpperCase() });
      else if (path.startsWith('/finance/')) calls.push({ ...call, route: `${method.toUpperCase()} ${path}` });
    };
    visit(source);
  }
  return { checker, calls, dynamic };
}
