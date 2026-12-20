import { Alert, Button } from '../ui';
import { LineList, type NotImported } from './import-outcome';

type BenefitImportDoneProps = {
  imported: number;
  notImported: NotImported[];
  canRetry: boolean;
  onRetry: () => void;
  onClose: () => void;
};

/** The result of a confirmation: what was imported, what was not and why. */
export function BenefitImportDone({ imported, notImported, canRetry, onRetry, onClose }: BenefitImportDoneProps) {
  return (
    <div className="card form-card">
      <Alert tone={notImported.length ? 'warning' : 'info'}>
        Importadas: {imported}. Não importadas: {notImported.length}.
        {notImported.length > 0 && <LineList label="Linhas não importadas" lines={notImported} />}
      </Alert>
      {canRetry && (
        <Button
          onClick={onRetry}
        >
          Carregar o ficheiro de novo
        </Button>
      )}
      <Button onClick={onClose}>Fechar</Button>
    </div>
  );
}
