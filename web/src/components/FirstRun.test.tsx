import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FirstRun, describeDriveError } from "./FirstRun";

function gates() {
  const onUseBrowserOnly = vi.fn();
  render(<FirstRun onUseBrowserOnly={onUseBrowserOnly} />);
  return { onUseBrowserOnly };
}

describe("FirstRun", () => {
  it("mantem o botao do Google visivel e inerte enquanto o login nao liga", () => {
    gates();
    expect(screen.getByRole("button", { name: "Continuar com Google" })).toBeDisabled();
    expect(screen.getByText("em breve")).toBeInTheDocument();
  });

  it("libera o botao quando googleReady, sem a etiqueta", () => {
    render(
      <FirstRun
        onUseBrowserOnly={vi.fn()}
        googleReady
      />,
    );
    expect(screen.getByRole("button", { name: "Continuar com Google" })).not.toBeDisabled();
    expect(screen.queryByText("em breve")).not.toBeInTheDocument();
  });

  it("continuar offline segue sem pasta e sem conta", () => {
    const { onUseBrowserOnly } = gates();
    fireEvent.click(screen.getByRole("button", { name: "Continuar offline" }));
    expect(onUseBrowserOnly).toHaveBeenCalledTimes(1);
  });

  it("diz que no offline as notas ficam neste navegador", () => {
    gates();
    expect(screen.getByText(/ficam neste navegador/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Escolher pasta/ })).not.toBeInTheDocument();
  });

  it("com googleReady e onDriveChosen, conectar mostra ocupado e o erro", async () => {
    let rejeitar: (erro: Error) => void = () => undefined;
    const onDriveChosen = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejeitar = reject;
        }),
    );
    render(
      <FirstRun
        onUseBrowserOnly={vi.fn()}
        googleReady
        onDriveChosen={onDriveChosen}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Continuar com Google" }));

    expect(onDriveChosen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Conectando/ })).toBeDisabled();

    rejeitar(new Error("sem permissao"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível abrir o cofre do Drive. Tente de novo.",
    );
  });

  it("erro 403 do Drive aparece como permissao, nao como 'tente de novo'", async () => {
    const onDriveChosen = vi.fn(async () => {
      throw new Error('Drive 403: {"error":{"message":"Google Drive API has not been used"}}');
    });
    render(
      <FirstRun
        onUseBrowserOnly={vi.fn()}
        googleReady
        onDriveChosen={onDriveChosen}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Continuar com Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sem permissão no Drive. A Drive API pode estar desligada no projeto.",
    );
  });
});

describe("erros do Drive", () => {
  it("explica a permissao do Drive desmarcada no consentimento", () => {
    expect(describeDriveError(new Error("drive_nao_autorizado"))).toBe(
      "Falta autorizar o Drive. Entre de novo e marque a permissão de ver e editar os arquivos que o app criar.",
    );
    expect(
      describeDriveError(
        new Error('Drive 403: {"error":{"errors":[{"reason":"insufficientFilePermissions"}]}}'),
      ),
    ).toBe(
      "Falta autorizar o Drive. Entre de novo e marque a permissão de ver e editar os arquivos que o app criar.",
    );
  });
});
