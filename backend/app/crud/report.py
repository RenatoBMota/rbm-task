import calendar
from datetime import datetime, timedelta, timezone
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.models.task import Task
from app.models.project import Project
from app.models.task_dependency import TaskDependency
from app.models.user import User
from app.models.crm import Deal, DealStage
from app.core.critical_path import compute_critical_path
from app.core.predictive_engine import project_risk
from app.core.timezone import BUSINESS_TZ, aware as _aware, start_of_day as _start_of_day
from app.crud.task import get_all_project_tasks
from app.crud.resource import task_cost


def build_executive_report(db: Session, project: Project) -> dict:
    tasks = get_all_project_tasks(db, project.id)
    now = datetime.now(timezone.utc)

    total = len(tasks)
    completed = sum(1 for t in tasks if t.is_completed)
    progress_percent = round(completed / total * 100, 1) if total else 0.0

    overdue = sum(
        1 for t in tasks if t.due_date and not t.is_completed and _aware(t.due_date) < now
    )

    task_ids = [t.id for t in tasks]
    dependencies = (
        db.query(TaskDependency)
        .filter(TaskDependency.task_id.in_(task_ids), TaskDependency.depends_on_id.in_(task_ids))
        .all()
        if task_ids
        else []
    )
    critical_ids = compute_critical_path(tasks, dependencies)

    total_cost = round(sum(task_cost(t) for t in tasks), 2)
    risk = project_risk(db, project.id)

    status_counts: dict[str, int] = {}
    for t in tasks:
        status_counts[t.status.value] = status_counts.get(t.status.value, 0) + 1
    status_breakdown = [{"status": k, "count": v} for k, v in status_counts.items()]

    assignee_ids = {t.assignee_id for t in tasks if t.assignee_id}
    team = []
    if assignee_ids:
        users_by_id = {u.id: u for u in db.query(User).filter(User.id.in_(assignee_ids)).all()}
        for uid in assignee_ids:
            user_tasks = [t for t in tasks if t.assignee_id == uid]
            user = users_by_id.get(uid)
            team.append({
                "user_id": uid,
                "full_name": user.full_name if user else "?",
                "active_task_count": sum(1 for t in user_tasks if not t.is_completed),
                "completed_task_count": sum(1 for t in user_tasks if t.is_completed),
            })
        team.sort(key=lambda r: r["active_task_count"], reverse=True)

    start = _aware(project.start_date)
    end = _aware(project.end_date)
    total_span = (end - start).total_seconds()
    expected_progress = 0.0
    if total_span > 0:
        elapsed = (now - start).total_seconds()
        expected_progress = round(min(max(elapsed / total_span, 0), 1) * 100, 1)

    return {
        "project_id": project.id,
        "project_name": project.name,
        "start_date": project.start_date,
        "end_date": project.end_date,
        "generated_at": now,
        "total_tasks": total,
        "completed_tasks": completed,
        "progress_percent": progress_percent,
        "expected_progress_percent": expected_progress,
        "on_schedule": progress_percent >= expected_progress - 10,
        "overdue_tasks": overdue,
        "critical_task_count": len(critical_ids),
        "total_cost": total_cost,
        "risk_score": risk["risk_score"],
        "risk_level": risk["level"],
        "status_breakdown": status_breakdown,
        "team": team,
    }


def _period_bounds(
    period: str,
    now: datetime,
    custom_start: datetime | None = None,
    custom_end: datetime | None = None,
) -> tuple[datetime, datetime, datetime, datetime]:
    if period == "custom":
        start = _aware(custom_start)
        end = _aware(custom_end)
        length = end - start
        return start, end, start - length, start

    # Calendar day/week/month boundaries must reflect the business timezone's wall
    # clock, not UTC's — otherwise "today" can be off by hours for users in Brazil.
    now = now.astimezone(BUSINESS_TZ)

    if period == "daily":
        # Calendar day: 00:00:00 to 23:59:59.999999
        start = _start_of_day(now)
        end = start + timedelta(days=1) - timedelta(microseconds=1)
        prev_start = start - timedelta(days=1)
        prev_end = start - timedelta(microseconds=1)
    elif period == "weekly":
        # Calendar week: Sunday to Saturday
        days_since_sunday = (now.weekday() + 1) % 7
        start = _start_of_day(now) - timedelta(days=days_since_sunday)
        end = start + timedelta(days=7) - timedelta(microseconds=1)
        prev_start = start - timedelta(days=7)
        prev_end = start - timedelta(microseconds=1)
    elif period == "monthly":
        # Calendar month: 1st to last day
        start = _start_of_day(now).replace(day=1)
        last_day = calendar.monthrange(start.year, start.month)[1]
        end = start.replace(day=last_day, hour=23, minute=59, second=59, microsecond=999999)
        prev_month_end = start - timedelta(microseconds=1)
        prev_start = prev_month_end.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        prev_end = prev_month_end
    else:
        raise ValueError("invalid period")
    return start, end, prev_start, prev_end


def build_recap(
    db: Session,
    workspace_id: int,
    period: str,
    custom_start: datetime | None = None,
    custom_end: datetime | None = None,
) -> dict:
    now = datetime.now(timezone.utc)
    start, end, prev_start, prev_end = _period_bounds(period, now, custom_start, custom_end)
    # The compared columns are stored in UTC - converting the (business
    # timezone) bounds to UTC here, for filtering only, keeps the comparison
    # correct under backends like SQLite that compare datetimes as plain ISO
    # strings rather than real instants, where two different UTC offsets near
    # a day boundary can otherwise sort in the wrong order. period_start/
    # period_end in the response below still use the original, business-
    # timezone values.
    start_utc, end_utc = start.astimezone(timezone.utc), end.astimezone(timezone.utc)
    prev_start_utc, prev_end_utc = prev_start.astimezone(timezone.utc), prev_end.astimezone(timezone.utc)
    project_ids = [p.id for p in db.query(Project.id).filter(Project.workspace_id == workspace_id).all()]

    if not project_ids:
        return {
            "period": period, "period_start": start, "period_end": end,
            "tasks_created": 0, "tasks_completed": 0, "tasks_overdue": 0,
            "previous_tasks_completed": 0, "completed_delta": 0, "top_contributors": [],
        }

    def count_created(a: datetime, b: datetime) -> int:
        return db.query(Task).filter(
            Task.project_id.in_(project_ids), Task.created_at >= a, Task.created_at < b
        ).count()

    def count_completed(a: datetime, b: datetime) -> int:
        return db.query(Task).filter(
            Task.project_id.in_(project_ids), Task.is_completed == True,
            Task.completed_at >= a, Task.completed_at < b,
        ).count()

    tasks_created = count_created(start_utc, end_utc)
    tasks_completed = count_completed(start_utc, end_utc)
    prev_completed = count_completed(prev_start_utc, prev_end_utc)

    tasks_overdue = db.query(Task).filter(
        Task.project_id.in_(project_ids), Task.is_completed == False,
        Task.due_date != None, Task.due_date < now,
    ).count()

    contributor_rows = (
        db.query(Task.assignee_id, func.count(Task.id))
        .filter(
            Task.project_id.in_(project_ids), Task.is_completed == True,
            Task.completed_at >= start_utc, Task.completed_at < end_utc, Task.assignee_id != None,
        )
        .group_by(Task.assignee_id)
        .order_by(func.count(Task.id).desc())
        .limit(5)
        .all()
    )
    user_ids = [r[0] for r in contributor_rows]
    users_by_id = {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}
    top_contributors = [
        {
            "user_id": uid,
            "full_name": users_by_id[uid].full_name if uid in users_by_id else "?",
            "completed_count": count,
        }
        for uid, count in contributor_rows
    ]

    return {
        "period": period,
        "period_start": start,
        "period_end": end,
        "tasks_created": tasks_created,
        "tasks_completed": tasks_completed,
        "tasks_overdue": tasks_overdue,
        "previous_tasks_completed": prev_completed,
        "completed_delta": tasks_completed - prev_completed,
        "top_contributors": top_contributors,
    }


def build_crm_recap(
    db: Session,
    workspace_id: int,
    period: str,
    custom_start: datetime | None = None,
    custom_end: datetime | None = None,
) -> dict:
    now = datetime.now(timezone.utc)
    start, end, prev_start, prev_end = _period_bounds(period, now, custom_start, custom_end)
    # See build_recap: always compare UTC-stored columns against UTC-normalized
    # bounds, since BUSINESS_TZ-shifted bounds mismatch raw values on SQLite.
    start_utc, end_utc = start.astimezone(timezone.utc), end.astimezone(timezone.utc)
    prev_start_utc, prev_end_utc = prev_start.astimezone(timezone.utc), prev_end.astimezone(timezone.utc)

    def count_won(a: datetime, b: datetime) -> int:
        return db.query(Deal).filter(
            Deal.workspace_id == workspace_id, Deal.stage == DealStage.WON,
            Deal.closed_at >= a, Deal.closed_at < b,
        ).count()

    def count_lost(a: datetime, b: datetime) -> int:
        return db.query(Deal).filter(
            Deal.workspace_id == workspace_id, Deal.stage == DealStage.LOST,
            Deal.closed_at >= a, Deal.closed_at < b,
        ).count()

    deals_created = db.query(Deal).filter(
        Deal.workspace_id == workspace_id, Deal.created_at >= start_utc, Deal.created_at < end_utc,
    ).count()
    deals_won = count_won(start_utc, end_utc)
    deals_lost = count_lost(start_utc, end_utc)
    previous_deals_won = count_won(prev_start_utc, prev_end_utc)

    won_value = db.query(func.coalesce(func.sum(Deal.value), 0)).filter(
        Deal.workspace_id == workspace_id, Deal.stage == DealStage.WON,
        Deal.closed_at >= start_utc, Deal.closed_at < end_utc,
    ).scalar()

    closed_count = deals_won + deals_lost
    conversion_rate = round(deals_won / closed_count * 100, 1) if closed_count else 0.0

    stage_rows = (
        db.query(Deal.stage, func.count(Deal.id), func.coalesce(func.sum(Deal.value), 0))
        .filter(Deal.workspace_id == workspace_id)
        .group_by(Deal.stage)
        .all()
    )
    counts_by_stage = {stage: (count, value) for stage, count, value in stage_rows}
    pipeline_by_stage = [
        {
            "stage": stage.value,
            "count": counts_by_stage.get(stage, (0, 0))[0],
            "value": float(counts_by_stage.get(stage, (0, 0))[1]),
        }
        for stage in DealStage
    ]

    return {
        "period": period,
        "period_start": start,
        "period_end": end,
        "deals_created": deals_created,
        "deals_won": deals_won,
        "deals_lost": deals_lost,
        "won_value": float(won_value or 0),
        "conversion_rate": conversion_rate,
        "previous_deals_won": previous_deals_won,
        "won_delta": deals_won - previous_deals_won,
        "pipeline_by_stage": pipeline_by_stage,
    }
