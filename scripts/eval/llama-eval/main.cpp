// Runs the helper prompts of scripts/eval-helpers.ts through the model on the host, the way
// llama.rn does on the phone: the model's own chat template with thinking off, the answer held to
// the JSON schema by a grammar, greedy decoding (temperature 0). One JSON request per stdin line,
// one JSON answer per stdout line. Prints nothing else, so prompts never reach a log.
#include "chat.h"
#include "common.h"
#include "json-schema-to-grammar.h"
#include "llama.h"
#include "sampling.h"

#include <chrono>
#include <cstdio>
#include <iostream>
#include <string>

using json = common_json;

static void quiet(enum ggml_log_level, const char *, void *) {}

int main(int argc, char ** argv) {
    if (argc < 2) {
        std::fprintf(stderr, "usage: llama-eval MODEL.gguf [n_ctx]\n");
        return 2;
    }
    llama_log_set(quiet, nullptr);
    llama_backend_init();

    common_params params;
    params.model.path = argv[1];
    params.n_ctx = argc > 2 ? std::stoi(argv[2]) : 512;
    params.n_batch = params.n_ctx;
    params.n_gpu_layers = 0;
    params.load_mode = LLAMA_LOAD_MODE_MMAP;
    params.no_extra_bufts = true;
    params.cpuparams.n_threads = 4;
    params.cpuparams_batch.n_threads = 4;

    auto init = common_init_from_params(params);
    llama_model * model = init->model();
    llama_context * ctx = init->context();
    if (model == nullptr || ctx == nullptr) {
        std::fprintf(stderr, "could not load the model\n");
        return 1;
    }
    const llama_vocab * vocab = llama_model_get_vocab(model);
    auto templates = common_chat_templates_init(model, "");

    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.empty()) continue;
        const auto started = std::chrono::steady_clock::now();
        json request = json::parse(line);
        json messages = json::array({
            {{"role", "system"}, {"content", request["system"].get<std::string>()}},
            {{"role", "user"}, {"content", request["user"].get<std::string>()}},
        });
        common_chat_templates_inputs inputs;
        inputs.use_jinja = true;
        inputs.messages = common_chat_msgs_parse_oaicompat(messages);
        inputs.json_schema = request["schema"].dump();
        inputs.enable_thinking = false;
        inputs.add_generation_prompt = true;
        common_chat_params chat = common_chat_templates_apply(templates.get(), inputs);

        common_params_sampling sampling = params.sampling;
        sampling.temp = 0.0f;
        if (!chat.grammar.empty()) {
            sampling.grammar = common_grammar(COMMON_GRAMMAR_TYPE_TOOL_CALLS, chat.grammar);
            sampling.grammar_lazy = chat.grammar_lazy;
            sampling.grammar_triggers = chat.grammar_triggers;
            sampling.generation_prompt = chat.generation_prompt;
        } else {
            sampling.grammar = common_grammar(COMMON_GRAMMAR_TYPE_USER, json_schema_to_grammar(request["schema"]));
        }

        llama_memory_clear(llama_get_memory(ctx), true);
        common_sampler * sampler = nullptr;
        bool plain_grammar = chat.grammar.empty();
        try {
            sampler = common_sampler_init(model, sampling);
        } catch (const std::exception &) {
            sampler = nullptr;
        }
        if (sampler == nullptr && !plain_grammar) {
            // Some chat templates (Qwen3 with thinking off) give a grammar whose prefix does not match
            // their own generation prompt; fall back to the plain schema grammar and say so.
            common_params_sampling plain = params.sampling;
            plain.temp = 0.0f;
            plain.grammar = common_grammar(COMMON_GRAMMAR_TYPE_USER, json_schema_to_grammar(request["schema"]));
            plain_grammar = true;
            sampler = common_sampler_init(model, plain);
        }
        if (sampler == nullptr) {
            std::cout << json({{"ok", false}, {"text", ""}, {"promptTokens", 0}, {"ms", 0}}).dump() << std::endl;
            continue;
        }
        std::vector<llama_token> tokens = common_tokenize(ctx, chat.prompt.str(), true, true);
        const int max_tokens = request.value("max_tokens", 16);
        std::string text;
        int n_past = 0;
        bool ok = llama_decode(ctx, llama_batch_get_one(tokens.data(), (int) tokens.size())) == 0;
        n_past += (int) tokens.size();
        for (int i = 0; ok && i < max_tokens; i++) {
            llama_token token = common_sampler_sample(sampler, ctx, -1);
            common_sampler_accept(sampler, token, true);
            if (llama_vocab_is_eog(vocab, token)) break;
            text += common_token_to_piece(ctx, token);
            ok = llama_decode(ctx, llama_batch_get_one(&token, 1)) == 0;
            n_past++;
        }
        common_sampler_free(sampler);
        const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - started).count();
        json answer = {{"ok", ok}, {"text", text}, {"promptTokens", tokens.size()}, {"ms", ms}, {"plainGrammar", plain_grammar}};
        std::cout << answer.dump() << std::endl;
    }
    llama_backend_free();
    return 0;
}
