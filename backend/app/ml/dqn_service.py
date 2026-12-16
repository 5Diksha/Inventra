from pathlib import Path
import numpy as np
from ..config import settings
from .research_constants import DQN_RECORDED_CONFIG, build_recorded_dqn_training_curve


class DQNOptimizationService:
    """
    Service wrapper for the trained DQN inventory replenishment agent.
    Lazily imports PyTorch and loads PyTorch checkpoint (`dqn_agent_ep120.pt`)
    when available; otherwise runs explicitly labelled DEMO MODE.
    """

    def __init__(self) -> None:
        self.model = None
        self.torch_module = None
        self.artifacts_loaded = False
        self.load_error: str | None = None
        self.refresh_artifacts()

    def refresh_artifacts(self) -> None:
        ckpt_path: Path = settings.MODEL_ARTIFACTS_DIR / settings.DQN_CHECKPOINT_FILE
        self.model = None
        self.artifacts_loaded = False
        self.load_error = None

        if not ckpt_path.exists():
            self.load_error = f"Checkpoint file not found in models_artifacts/: {ckpt_path.name}"
            return

        try:
            import torch
            import torch.nn as nn

            class QNetwork(nn.Module):
                def __init__(self, state_dim: int = 6, action_dim: int = 7) -> None:
                    super().__init__()
                    self.net = nn.Sequential(
                        nn.Linear(state_dim, 128),
                        nn.ReLU(),
                        nn.Linear(128, 128),
                        nn.ReLU(),
                        nn.Linear(128, action_dim),
                    )

                def forward(self, x):
                    return self.net(x)

            net = QNetwork(
                state_dim=DQN_RECORDED_CONFIG["state_dim"],
                action_dim=DQN_RECORDED_CONFIG["action_dim"],
            )
            state_dict = torch.load(ckpt_path, map_location="cpu", weights_only=True)
            if isinstance(state_dict, dict) and "state_dict" in state_dict:
                state_dict = state_dict["state_dict"]
            net.load_state_dict(state_dict)
            net.eval()
            self.torch_module = torch
            self.model = net
            self.artifacts_loaded = True
        except Exception as exc:
            self.load_error = f"Failed to load DQN checkpoint: {exc}"
            self.model = None
            self.artifacts_loaded = False

    def get_status(self) -> dict:
        return {
            "mode": "ARTIFACT_MODEL" if self.artifacts_loaded else "DEMO_MODE",
            "artifacts_loaded": self.artifacts_loaded,
            "checkpoint_path": str(settings.MODEL_ARTIFACTS_DIR / settings.DQN_CHECKPOINT_FILE),
            "status_message": (
                "Loaded trained DQN agent checkpoint (Episode 120)."
                if self.artifacts_loaded
                else f"DEMO MODE ACTIVE — {self.load_error}. Policy evaluation uses deterministic simulation scoring and is NOT a live trained-agent output."
            ),
            "config": DQN_RECORDED_CONFIG,
            "training_curve": build_recorded_dqn_training_curve(),
        }

    def evaluate_state(
        self,
        *,
        available_stock: int,
        pending_orders: int,
        forecasted_demand: float,
        demand_std: float = 45.0,
        lead_time: int = 3,
        safety_stock: int = 100,
    ) -> dict:
        self.refresh_artifacts()
        actions = DQN_RECORDED_CONFIG["available_actions"]
        state_vector = [
            float(available_stock),
            float(pending_orders),
            float(forecasted_demand),
            float(demand_std),
            float(lead_time),
            float(safety_stock),
        ]

        horizon_demand = max(0.0, forecasted_demand * (lead_time + 1))
        inventory_position = available_stock + pending_orders

        action_evaluations = []
        for qty in actions:
            projected_supply = inventory_position + qty
            expected_shortage = max(0.0, horizon_demand + safety_stock * 0.25 - projected_supply)
            expected_ending = max(0.0, projected_supply - horizon_demand)
            holding_cost = expected_ending * 0.45 * (lead_time + 1)
            stockout_cost = expected_shortage * 14.0
            ordering_cost = (120.0 + 0.85 * qty) if qty > 0 else 0.0
            total_cost = holding_cost + stockout_cost + ordering_cost
            reward = -total_cost / 1000.0
            fulfilment = (
                100.0
                if horizon_demand <= 0
                else min(100.0, max(0.0, ((horizon_demand - min(expected_shortage, horizon_demand)) / horizon_demand) * 100.0))
            )
            action_evaluations.append({
                "action_qty": qty,
                "holding_cost": round(holding_cost, 2),
                "stockout_cost": round(stockout_cost, 2),
                "ordering_cost": round(ordering_cost, 2),
                "estimated_total_cost": round(total_cost, 2),
                "simulated_reward": round(reward, 3),
                "expected_fulfilment_pct": round(fulfilment, 2),
            })

        if self.artifacts_loaded and self.model is not None and self.torch_module is not None:
            mode = "ARTIFACT_MODEL"
            with self.torch_module.no_grad():
                tensor_state = self.torch_module.tensor([state_vector], dtype=self.torch_module.float32)
                q_vals = self.model(tensor_state).squeeze(0).numpy()
            best_idx = int(np.argmax(q_vals))
            for idx, item in enumerate(action_evaluations):
                item["q_value"] = round(float(q_vals[idx]), 4)
                item["is_recommended"] = idx == best_idx
            recommended_qty = actions[best_idx]
            notice = "Inference executed directly via loaded PyTorch DQN checkpoint (Episode 120)."
        else:
            mode = "DEMO_MODE"
            best_item = min(action_evaluations, key=lambda x: x["estimated_total_cost"])
            recommended_qty = best_item["action_qty"]
            for item in action_evaluations:
                item["q_value"] = item["simulated_reward"]
                item["is_recommended"] = item["action_qty"] == recommended_qty
            notice = (
                "DEMO MODE — PyTorch DQN checkpoint file is not present locally. "
                "Recommendation and action Q-values below are computed by the environment cost-reward simulator, NOT a trained DQN neural network."
            )

        rec_eval = next(a for a in action_evaluations if a["action_qty"] == recommended_qty)
        no_rep_eval = action_evaluations[0]
        naive_target = max(0.0, horizon_demand + safety_stock - inventory_position)
        fc_action = min(actions, key=lambda a: abs(a - naive_target))
        fc_eval = next(a for a in action_evaluations if a["action_qty"] == fc_action)

        return {
            "mode": mode,
            "artifacts_loaded": self.artifacts_loaded,
            "notice": notice,
            "config": DQN_RECORDED_CONFIG,
            "state": {
                "available_stock": available_stock,
                "pending_orders": pending_orders,
                "forecasted_demand": round(forecasted_demand, 2),
                "demand_std": round(demand_std, 2),
                "lead_time": lead_time,
                "safety_stock": safety_stock,
                "inventory_position": inventory_position,
                "lead_time_demand_estimate": round(horizon_demand, 2),
            },
            "state_vector": state_vector,
            "recommended_action_qty": recommended_qty,
            "estimated_total_cost": rec_eval["estimated_total_cost"],
            "expected_fulfilment_pct": rec_eval["expected_fulfilment_pct"],
            "action_evaluations": action_evaluations,
            "baseline_comparison": [
                {
                    "policy": f"DQN Recommended ({recommended_qty} units)" if mode == "ARTIFACT_MODEL" else f"Demo Policy ({recommended_qty} units)",
                    "order_qty": recommended_qty,
                    "estimated_cost": rec_eval["estimated_total_cost"],
                    "fulfilment_pct": rec_eval["expected_fulfilment_pct"],
                },
                {
                    "policy": f"Forecast-Heuristic ({fc_action} units)",
                    "order_qty": fc_action,
                    "estimated_cost": fc_eval["estimated_total_cost"],
                    "fulfilment_pct": fc_eval["expected_fulfilment_pct"],
                },
                {
                    "policy": "No-Replenishment (0 units)",
                    "order_qty": 0,
                    "estimated_cost": no_rep_eval["estimated_total_cost"],
                    "fulfilment_pct": no_rep_eval["expected_fulfilment_pct"],
                },
            ],
        }


dqn_service = DQNOptimizationService()
