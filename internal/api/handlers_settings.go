package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/joseti/dyarium/internal/analyze"
	"github.com/joseti/dyarium/internal/jobs"
	"github.com/joseti/dyarium/internal/mcpserver"
	"github.com/joseti/dyarium/internal/store"
)

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := s.deps.Store.ListSettings(r.Context())
	if err != nil {
		s.writeInternal(w, r, "internal", err)
		return
	}
	whisperModel := settings["whisper_model"]
	if whisperModel == "" {
		whisperModel = s.deps.Config.WhisperModel
	}
	analyzeEnabled := settings["analyze_enabled"]
	if analyzeEnabled == "" {
		analyzeEnabled = strconv.FormatBool(s.deps.Config.AnalyzeEnabled)
	}
	analyzeBaseURL := settings["analyze_base_url"]
	if analyzeBaseURL == "" {
		analyzeBaseURL = s.deps.Config.AnalyzeBaseURL
	}
	analyzeModel := settings["analyze_model"]
	if analyzeModel == "" {
		analyzeModel = s.deps.Config.AnalyzeModel
	}
	analysisThemes := settings["analysis_themes"]
	if strings.TrimSpace(analysisThemes) == "" {
		analysisThemes = strings.Join(analyze.DefaultThemes, ", ")
	}
	analyzeProvider := settings["analyze_provider"]
	if analyzeProvider == "" {
		analyzeProvider = defaultString(s.deps.Config.AnalyzeProvider, analyze.ProviderOpenAI)
	}
	// All notes belong to the diarist unless the app says otherwise. The key is
	// absent on an instance that never opened the setting, so the default is on.
	allNotesMine := settings["all_notes_mine"]
	if allNotesMine == "" {
		allNotesMine = "true"
	}
	// O pacote do MCP e o dono dos padroes: a tela e as ferramentas leem os
	// mesmos numeros, sem copia de constante na API.
	mcp := mcpserver.SettingsFromValues(settings)
	writeJSON(w, http.StatusOK, map[string]any{
		"owner_name":            settings["owner_name"],
		"all_notes_mine":        allNotesMine == "true",
		"map_mode":              mapModeValue(settings["map_mode"]),
		"trim_silence":          settings["trim_silence"] == "true",
		"max_whisper_rss_mb":    toInt(settings["max_whisper_rss_mb"]),
		"whisper_model":         whisperModel,
		"whisper_language":      settings["whisper_language"],
		"transcribe_provider":   defaultString(settings["transcribe_provider"], "whisper"),
		"deepgram_model":        defaultString(settings["deepgram_model"], "nova-2"),
		"deepgram_api_key_set":  settings["deepgram_api_key"] != "",
		"analyze_enabled":       analyzeEnabled == "true",
		"analyze_provider":      analyzeProvider,
		"analyze_local_runtime": settings["analyze_local_runtime"],
		"analyze_base_url":      analyzeBaseURL,
		"analyze_model":         analyzeModel,
		"analyze_api_key_set":   settings["analyze_api_key"] != "",
		"analyze_concurrency":   toInt(settings["analyze_concurrency"]),
		"analysis_themes":       analysisThemes,
		"review_enabled":        settings["review_enabled"] == "true",
		"literal_transcript":    settings["literal_transcript"] == "true",
		"mcp_paused":            mcp.Paused,
		"mcp_idle_hours":        mcp.IdleHours,
		"mcp_history_sessions":  mcp.HistorySessions,
		"mcp_include_commits":   mcp.IncludeCommits,
		"mcp_include_links":     mcp.IncludeLinks,
		"mcp_store_full_path":   mcp.StoreFullPath,
		"mcp_machine_alias":     mcp.MachineAlias,
	})
}

func defaultString(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

// Modos do mapa de relacoes: o plano de sempre e a esfera 3D. A lista e
// fechada: um valor fora dela no banco nunca chega ao cliente como se fosse
// configuracao valida.
const (
	MapModePlane  = "plane"
	MapModeSphere = "sphere"
)

func mapModeValue(stored string) string {
	switch stored {
	case MapModePlane, MapModeSphere:
		return stored
	default:
		return MapModePlane
	}
}

func (s *Server) handlePutSettings(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "corpo invalido")
		return
	}
	ctx := r.Context()
	set := func(key, value string) bool {
		if err := s.deps.Store.SetSetting(ctx, key, value); err != nil {
			s.writeInternal(w, r, "internal", err)
			return false
		}
		return true
	}
	for key, value := range body {
		switch key {
		case "owner_name":
			name, ok := value.(string)
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_value", "owner_name deve ser texto")
				return
			}
			name = strings.TrimSpace(name)
			if len([]rune(name)) > 80 {
				writeError(w, http.StatusBadRequest, "invalid_value", "owner_name tem no maximo 80 caracteres")
				return
			}
			if !set(key, name) {
				return
			}
		case "all_notes_mine":
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", "all_notes_mine deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case "map_mode":
			str, ok := value.(string)
			if !ok || (str != MapModePlane && str != MapModeSphere) {
				writeError(w, http.StatusBadRequest, "invalid_value", "map_mode deve ser plane ou sphere")
				return
			}
			if !set(key, str) {
				return
			}
		case "trim_silence":
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", "trim_silence deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case "max_whisper_rss_mb":
			n, err := toNumber(value)
			if err != nil || n < 0 {
				writeError(w, http.StatusBadRequest, "invalid_value", "max_whisper_rss_mb deve ser inteiro >= 0")
				return
			}
			if !set(key, strconv.Itoa(n)) {
				return
			}
		case "analyze_local_runtime":
			str, ok := value.(string)
			if !ok || (str != "" && str != "ollama" && str != "embedded") {
				writeError(w, http.StatusBadRequest, "invalid_value", "analyze_local_runtime deve ser ollama, embedded ou vazio")
				return
			}
			if !set(key, str) {
				return
			}
		case "analyze_concurrency":
			n, err := toNumber(value)
			if err != nil || n < 0 || n > 16 {
				writeError(w, http.StatusBadRequest, "invalid_value", "analyze_concurrency deve ser inteiro entre 0 e 16")
				return
			}
			if !set(key, strconv.Itoa(n)) {
				return
			}
		case "whisper_model", "whisper_language", "analyze_provider", "analyze_base_url", "analyze_model",
			"analyze_api_key", "transcribe_provider", "deepgram_api_key", "deepgram_model", "analysis_themes":
			str, ok := value.(string)
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_value", key+" deve ser texto")
				return
			}
			if !set(key, str) {
				return
			}
		case "review_enabled", "literal_transcript":
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", key+" deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case "analyze_enabled":
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", "analyze_enabled deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case mcpserver.SettingPaused:
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", "mcp_paused deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case mcpserver.SettingIncludeCommits, mcpserver.SettingIncludeLinks, mcpserver.SettingStoreFullPath:
			b, err := toBool(value)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_value", key+" deve ser booleano")
				return
			}
			if !set(key, strconv.FormatBool(b)) {
				return
			}
		case mcpserver.SettingIdleHours:
			n, err := toNumber(value)
			if err != nil || n < mcpserver.MinIdleHours || n > mcpserver.MaxIdleHours {
				writeError(w, http.StatusBadRequest, "invalid_value",
					fmt.Sprintf("mcp_idle_hours deve ser inteiro entre %d e %d", mcpserver.MinIdleHours, mcpserver.MaxIdleHours))
				return
			}
			if !set(key, strconv.Itoa(n)) {
				return
			}
		case mcpserver.SettingHistorySessions:
			n, err := toNumber(value)
			if err != nil || n < mcpserver.MinHistorySessions || n > mcpserver.MaxHistorySessions {
				writeError(w, http.StatusBadRequest, "invalid_value",
					fmt.Sprintf("mcp_history_sessions deve ser inteiro entre %d e %d", mcpserver.MinHistorySessions, mcpserver.MaxHistorySessions))
				return
			}
			if !set(key, strconv.Itoa(n)) {
				return
			}
		case mcpserver.SettingMachineAlias:
			str, ok := value.(string)
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_value", "mcp_machine_alias deve ser texto")
				return
			}
			str = strings.TrimSpace(str)
			if len([]rune(str)) > mcpserver.MaxMachineAliasRunes {
				writeError(w, http.StatusBadRequest, "invalid_value",
					fmt.Sprintf("mcp_machine_alias tem no maximo %d caracteres", mcpserver.MaxMachineAliasRunes))
				return
			}
			if strings.IndexFunc(str, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
				writeError(w, http.StatusBadRequest, "invalid_value", "mcp_machine_alias com caracter de controle")
				return
			}
			if !set(key, str) {
				return
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func toBool(v any) (bool, error) {
	switch t := v.(type) {
	case bool:
		return t, nil
	case string:
		return strconv.ParseBool(t)
	default:
		return false, errInvalidBool
	}
}

var errInvalidBool = &boolError{}

type boolError struct{}

func (*boolError) Error() string { return "valor invalido" }

func toNumber(v any) (int, error) {
	switch t := v.(type) {
	case float64:
		return int(t), nil
	case int:
		return t, nil
	case string:
		return strconv.Atoi(t)
	default:
		return 0, errInvalidBool
	}
}

func toInt(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}

func (s *Server) handleGetAnalysis(w http.ResponseWriter, r *http.Request) {
	a, ok, err := s.deps.Store.GetAnalysis(r.Context(), r.PathValue("id"))
	if err != nil {
		s.writeInternal(w, r, "internal", err)
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "analise indisponivel")
		return
	}
	// O nome exibido vem da tabela de entidades (e dos aliases), nunca da copia
	// congelada na analise: renomear "Mariana" para "Marianna" muda todas as
	// notas sem duplicar pessoas.
	names, nameErr := s.deps.Store.EntityNameMap(r.Context())
	if nameErr != nil {
		names = map[string]string{}
	}
	aliasPairs, _ := s.deps.Store.EntityAliasPairs(r.Context())
	summary := canonicalizeAnalysisText(a.Summary, aliasPairs)
	body := map[string]any{
		// Quem produziu: "app", "server", "browser" ou "api".
		"origin": a.Origin,
		// Aparelho que processou quando a origem e "browser" (vazio nas outras).
		"device_id":       a.DeviceID,
		"device_name":     a.DeviceName,
		"model":           a.Model,
		"sentiment":       a.Sentiment,
		"sentiment_label": a.SentimentLabel,
		"emotions":        rawJSON(a.Emotions),
		"people":          canonicalNameList(a.People, names, store.EntityPerson),
		"places":          canonicalNameList(a.Places, names, store.EntityPlace),
		"summary":         summary,
		// Compreensao logica da transcricao (0 a 100); -1 quando nao medida.
		"comprehension":        a.Comprehension,
		"comprehension_source": a.ComprehensionSource,
		"stutter_rate":         a.StutterRate,
		"hesitation_rate":      a.HesitationRate,
		"revised_segments":     a.RevisedSegments,
	}
	if data := strings.TrimSpace(a.Data); data != "" && json.Valid([]byte(data)) {
		var rich analyze.Result
		if err := json.Unmarshal([]byte(data), &rich); err == nil {
			for i := range rich.People {
				rich.People[i].Name = store.CanonicalEntityName(names, store.EntityPerson, rich.People[i].Name)
			}
			for i := range rich.Places {
				rich.Places[i].Name = store.CanonicalEntityName(names, store.EntityPlace, rich.Places[i].Name)
			}
			for i := range rich.Themes {
				rich.Themes[i].Name = store.CanonicalEntityName(names, store.EntityTheme, rich.Themes[i].Name)
			}
			for i, decision := range rich.Decisions {
				rich.Decisions[i] = store.CanonicalEntityName(names, store.EntityDecision, decision)
			}
			for i := range rich.Sections {
				for j := range rich.Sections[i].Themes {
					rich.Sections[i].Themes[j].Name = store.CanonicalEntityName(names, store.EntityTheme, rich.Sections[i].Themes[j].Name)
				}
				for j, decision := range rich.Sections[i].Decisions {
					rich.Sections[i].Decisions[j] = store.CanonicalEntityName(names, store.EntityDecision, decision)
				}
				rich.Sections[i].Reading = canonicalizeAnalysisText(rich.Sections[i].Reading, aliasPairs)
				rich.Sections[i].Summary = canonicalizeAnalysisText(rich.Sections[i].Summary, aliasPairs)
				for j := range rich.Sections[i].KeyMoments {
					rich.Sections[i].KeyMoments[j].Text = canonicalizeAnalysisText(rich.Sections[i].KeyMoments[j].Text, aliasPairs)
				}
			}
			rich.Reading = canonicalizeAnalysisText(rich.Reading, aliasPairs)
			for i := range rich.KeyMoments {
				rich.KeyMoments[i].Text = canonicalizeAnalysisText(rich.KeyMoments[i].Text, aliasPairs)
			}
			for i := range rich.Questions {
				rich.Questions[i] = canonicalizeAnalysisText(rich.Questions[i], aliasPairs)
			}
			for i := range rich.Decisions {
				rich.Decisions[i] = canonicalizeAnalysisText(rich.Decisions[i], aliasPairs)
			}
			body["emotions_detail"] = rich.Emotions
			body["people_detail"] = rich.People
			body["places_detail"] = rich.Places
			body["themes"] = rich.Themes
			body["reading"] = rich.Reading
			body["sections"] = rich.Sections
			body["key_moments"] = rich.KeyMoments
			body["questions"] = rich.Questions
			body["decisions"] = rich.Decisions
			body["tasks"] = rich.Tasks
			body["ideas"] = rich.Ideas
			body["events"] = rich.Events
			body["epiphanies"] = rich.Epiphanies
			if rich.Coverage != nil {
				body["coverage"] = rich.Coverage
			}
			if rich.SchemaVersion > 0 {
				body["schema_version"] = rich.SchemaVersion
			}
			if rich.SentenceSource != "" {
				body["sentence_source"] = rich.SentenceSource
			}
			body["data"] = json.RawMessage(data)
		}
	}
	writeJSON(w, http.StatusOK, body)
}

// canonicalizeAnalysisText replaces old entity spellings in the analysis prose
// and in the transcript display with the current name. It only touches whole
// words and only names (never pronouns): the stored text, the audio and what was
// said stay exactly as recorded.
func canonicalizeAnalysisText(text string, pairs []store.EntityNamePair) string {
	if text == "" || len(pairs) == 0 {
		return text
	}
	for _, pair := range pairs {
		if pair.Old == "" || strings.EqualFold(pair.Old, pair.New) {
			continue
		}
		// Defesa em profundidade: mesmo que uma lista antiga ainda traga um
		// pronome, o texto citado nao troca gramatica por nome.
		if !store.RewritableAlias(pair.Old) {
			continue
		}
		pattern := regexp.MustCompile(`(?i)(^|[^\p{L}\p{N}])` + regexp.QuoteMeta(pair.Old) + `([^\p{L}\p{N}]|$)`)
		replacement := `${1}` + strings.ReplaceAll(pair.New, "$", "$$") + `${2}`
		text = pattern.ReplaceAllString(text, replacement)
	}
	return text
}

// canonicalNameList rewrites a legacy JSON array of names through the entity
// table. Invalid/empty JSON stays nil, like rawJSON.
func canonicalNameList(raw string, names map[string]string, kind string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" || !json.Valid([]byte(raw)) {
		return nil
	}
	var list []string
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		return nil
	}
	for i, name := range list {
		list[i] = store.CanonicalEntityName(names, kind, name)
	}
	return list
}

// rawJSON embeds a stored JSON string as a real JSON value (object/array),
// returning nil when the stored value is empty or invalid.
func rawJSON(s string) any {
	s = strings.TrimSpace(s)
	if s == "" || !json.Valid([]byte(s)) {
		return nil
	}
	return json.RawMessage(s)
}

func (s *Server) handleAnalyze(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if !s.analyzeEnabled(ctx) && !s.deps.Presence.Preferred() {
		writeError(w, http.StatusConflict, "analyze_disabled", "analise desligada")
		return
	}
	id := r.PathValue("id")
	if _, err := s.deps.Store.GetEntry(ctx, id); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "entrada inexistente")
		return
	}
	// Antes de prometer a analise, confirma que o provedor responde. Sem isso o
	// usuario descobria a chave/modelo quebrados depois de a nota falhar, e o
	// clique virava uma promessa que nao se cumpria. Com um worker do navegador
	// ativo nao ha provedor para testar: quem responde e o PC do usuario.
	if !s.deps.Presence.Preferred() {
		if err := s.pingProvider(ctx); err != nil {
			writeError(w, http.StatusBadGateway, "ai_unavailable", analyze.FriendlyError(err))
			return
		}
	}
	// A chave e a mesma da analise automatica: um clique enquanto o worker ja
	// analisa nao pode abrir uma segunda passada concorrente na mesma nota.
	if _, err := s.deps.Queue.Enqueue(ctx, jobs.TypeAnalyze, jobs.AnalyzeKey(id), jobs.AnalyzePayload{EntryID: id}); err != nil {
		s.writeInternal(w, r, "internal", err)
		return
	}
	_ = s.deps.Store.UpdateEntryStatus(ctx, id, store.EntryAnalyzing)
	s.deps.Events.Publish("entry.status", map[string]string{"entry_id": id, "status": store.EntryAnalyzing})
	writeJSON(w, http.StatusAccepted, map[string]string{"status": store.EntryAnalyzing})
}

// analyzeClient builds the provider client from the saved settings, the same
// merge the worker uses. Testar o cliente do boot testaria outra configuracao.
func (s *Server) analyzeClient(ctx context.Context) *analyze.Client {
	base := analyze.Config{
		Enabled:      s.deps.Config.AnalyzeEnabled,
		Provider:     s.deps.Config.AnalyzeProvider,
		BaseURL:      s.deps.Config.AnalyzeBaseURL,
		APIKey:       s.deps.Config.AnalyzeAPIKey,
		Model:        s.deps.Config.AnalyzeModel,
		AllNotesMine: true,
	}
	settings, err := s.deps.Store.ListSettings(ctx)
	if err != nil {
		settings = nil
	}
	cfg := analyze.ConfigFromSettings(base, settings)
	s.applyLocalRuntime(&cfg)
	return analyze.New(cfg)
}

// pingProvider faz uma chamada minima ao provedor de IA. Falha na chave, no
// endpoint ou no modelo aparece na hora, no clique, e nao depois.
func (s *Server) pingProvider(ctx context.Context) error {
	// Starting the embedded llama.cpp server can take longer than a hosted
	// provider health check; the context has to cover the model load.
	pingCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	release, err := s.acquireConfiguredLocalAI(pingCtx)
	if err != nil {
		return err
	}
	defer release()
	err = s.analyzeClient(pingCtx).Ping(pingCtx)
	if err != nil && errors.Is(err, analyze.ErrDisabled) {
		return nil
	}
	if err != nil && s.deps.Logger != nil {
		// Detalhe do provedor so no log do servidor; o usuario recebe a mensagem
		// amigavel.
		s.deps.Logger.Warn("ia: ping ao provedor falhou", "erro", err)
	}
	return err
}

func (s *Server) analyzeEnabled(ctx context.Context) bool {
	v, ok, err := s.deps.Store.GetSetting(ctx, "analyze_enabled")
	if err != nil || !ok {
		return s.deps.Config.AnalyzeEnabled
	}
	return v == "true"
}
