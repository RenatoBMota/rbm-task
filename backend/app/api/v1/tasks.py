from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.task import TaskPriority
from app.crud.task import (
    get_task, get_tasks, get_today_tasks, get_overdue_tasks, get_completed_today_tasks, get_board_tasks,
    get_standalone_board_tasks, get_subtasks, create_task, update_task, delete_task, move_task, duplicate_task
)
from app.crud.task_history import get_history
from app.crud.task_dependency import (
    get_dependency, get_dependencies, add_dependency, update_dependency, remove_dependency,
)
from app.crud.label import get_label, attach_label, detach_label
from app.crud.reminder import get_reminder, get_reminders, create_reminder, delete_reminder
from app.crud.resource import (
    get_resource, get_assignment, get_task_assignments, assign_resource, update_assignment, remove_assignment,
)
from app.api.access import require_project_member, require_task_access, require_workspace_member
from app.core.exceptions import TaskDateRangeError
from app.models.user import User
from app.schemas.task import TaskCreate, TaskUpdate, TaskOut, TaskMove, TaskDuplicate
from app.schemas.task_history import TaskHistoryOut
from app.schemas.task_dependency import TaskDependencyCreate, TaskDependencyUpdate, TaskDependencyOut
from app.schemas.reminder import ReminderCreate, ReminderOut
from app.schemas.resource import ResourceAssignmentCreate, ResourceAssignmentUpdate, ResourceAssignmentOut

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("", response_model=list[TaskOut])
def list_tasks(
    project_id: int | None = None,
    workspace_id: int | None = None,
    priority: TaskPriority | None = None,
    is_completed: bool | None = None,
    due_after: datetime | None = None,
    due_before: datetime | None = None,
    ref_after: datetime | None = None,
    ref_before: datetime | None = None,
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if project_id:
        require_project_member(db, project_id, current_user.id)
        return get_tasks(
            db, project_id=project_id, priority=priority, is_completed=is_completed,
            due_after=due_after, due_before=due_before, ref_after=ref_after, ref_before=ref_before,
            skip=skip, limit=limit,
        )
    if not workspace_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="workspace_id é obrigatório.")
    require_workspace_member(db, workspace_id, current_user.id)
    return get_tasks(
        db, assignee_id=current_user.id, workspace_id=workspace_id, priority=priority,
        is_completed=is_completed, due_after=due_after, due_before=due_before,
        ref_after=ref_after, ref_before=ref_before, skip=skip, limit=limit,
    )


@router.get("/today", response_model=list[TaskOut])
def list_today_tasks(
    workspace_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return get_today_tasks(db, current_user.id, workspace_id=workspace_id)


@router.get("/completed-today", response_model=list[TaskOut])
def list_completed_today_tasks(
    workspace_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return get_completed_today_tasks(db, current_user.id, workspace_id=workspace_id)


@router.get("/overdue", response_model=list[TaskOut])
def list_overdue_tasks(
    workspace_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return get_overdue_tasks(db, current_user.id, workspace_id=workspace_id)


@router.get("/board", response_model=list[TaskOut])
def list_board_tasks(
    project_id: int | None = None,
    workspace_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if project_id is None:
        if not workspace_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="workspace_id é obrigatório.")
        require_workspace_member(db, workspace_id, current_user.id)
        return get_standalone_board_tasks(db, current_user.id, workspace_id)
    require_project_member(db, project_id, current_user.id)
    return get_board_tasks(db, project_id)


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create(
    task_in: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if task_in.project_id:
        require_project_member(db, task_in.project_id, current_user.id)
    elif task_in.workspace_id:
        require_workspace_member(db, task_in.workspace_id, current_user.id)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe um projeto ou uma área de trabalho para a tarefa.",
        )
    try:
        return create_task(db, task_in, creator_id=current_user.id)
    except TaskDateRangeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.get("/{task_id}", response_model=TaskOut)
def get(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return require_task_access(db, task_id, current_user.id)


@router.get("/{task_id}/subtasks", response_model=list[TaskOut])
def list_subtasks(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return get_subtasks(db, task_id)


@router.put("/{task_id}", response_model=TaskOut)
@router.patch("/{task_id}", response_model=TaskOut)
def update(
    task_id: int,
    task_in: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    try:
        return update_task(db, task, task_in, changed_by_id=current_user.id)
    except TaskDateRangeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.patch("/{task_id}/move", response_model=TaskOut)
def move(
    task_id: int,
    move_in: TaskMove,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    return move_task(db, task, move_in.status, move_in.position, changed_by_id=current_user.id)


@router.get("/{task_id}/history", response_model=list[TaskHistoryOut])
def list_history(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return get_history(db, task_id)


def _dependency_out(dep) -> TaskDependencyOut:
    return TaskDependencyOut(
        id=dep.id,
        task_id=dep.task_id,
        depends_on_id=dep.depends_on_id,
        depends_on_title=dep.depends_on.title,
        depends_on_completed=dep.depends_on.is_completed,
        dependency_type=dep.dependency_type,
        lag_days=dep.lag_days,
        hardness=dep.hardness,
    )


@router.get("/{task_id}/dependencies", response_model=list[TaskDependencyOut])
def list_dependencies(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return [_dependency_out(dep) for dep in get_dependencies(db, task_id)]


@router.post("/{task_id}/dependencies", response_model=TaskDependencyOut, status_code=status.HTTP_201_CREATED)
def create_dependency(
    task_id: int,
    dependency_in: TaskDependencyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    require_task_access(db, dependency_in.depends_on_id, current_user.id)
    try:
        dependency = add_dependency(
            db,
            task_id,
            dependency_in.depends_on_id,
            dependency_type=dependency_in.dependency_type,
            lag_days=dependency_in.lag_days,
            hardness=dependency_in.hardness,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return _dependency_out(dependency)


@router.put("/{task_id}/dependencies/{dependency_id}", response_model=TaskDependencyOut)
def update_dependency_route(
    task_id: int,
    dependency_id: int,
    dependency_in: TaskDependencyUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    dependency = get_dependency(db, dependency_id)
    if not dependency or dependency.task_id != task_id:
        raise HTTPException(status_code=404, detail="Dependência não encontrada")
    dependency = update_dependency(
        db,
        dependency,
        dependency_type=dependency_in.dependency_type,
        lag_days=dependency_in.lag_days,
        hardness=dependency_in.hardness,
    )
    return _dependency_out(dependency)


@router.delete("/{task_id}/dependencies/{dependency_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dependency(
    task_id: int,
    dependency_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    dependency = get_dependency(db, dependency_id)
    if not dependency or dependency.task_id != task_id:
        raise HTTPException(status_code=404, detail="Dependência não encontrada")
    remove_dependency(db, dependency)


@router.post("/{task_id}/duplicate", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def duplicate(
    task_id: int,
    duplicate_in: TaskDuplicate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    return duplicate_task(db, task, duplicate_in.title, creator_id=current_user.id)


@router.post("/{task_id}/labels/{label_id}", response_model=TaskOut)
def add_label(
    task_id: int,
    label_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    label = get_label(db, label_id, owner_id=current_user.id)
    if not label:
        raise HTTPException(status_code=404, detail="Etiqueta não encontrada")
    return attach_label(db, task, label)


@router.delete("/{task_id}/labels/{label_id}", response_model=TaskOut)
def remove_label(
    task_id: int,
    label_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    label = get_label(db, label_id, owner_id=current_user.id)
    if not label:
        raise HTTPException(status_code=404, detail="Etiqueta não encontrada")
    return detach_label(db, task, label)


@router.get("/{task_id}/reminders", response_model=list[ReminderOut])
def list_reminders(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return get_reminders(db, task_id)


@router.post("/{task_id}/reminders", response_model=ReminderOut, status_code=status.HTTP_201_CREATED)
def create_task_reminder(
    task_id: int,
    reminder_in: ReminderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return create_reminder(db, task_id, reminder_in.remind_at)


@router.delete("/{task_id}/reminders/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task_reminder(
    task_id: int,
    reminder_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    reminder = get_reminder(db, reminder_id)
    if not reminder or reminder.task_id != task_id:
        raise HTTPException(status_code=404, detail="Lembrete não encontrado")
    delete_reminder(db, reminder)


def _assignment_out(a) -> ResourceAssignmentOut:
    return ResourceAssignmentOut(
        id=a.id,
        task_id=a.task_id,
        resource_id=a.resource_id,
        resource_name=a.resource.name,
        standard_rate=a.resource.standard_rate,
        allocation_percent=a.allocation_percent,
        is_coordinator=a.is_coordinator,
    )


@router.get("/{task_id}/resources", response_model=list[ResourceAssignmentOut])
def list_task_resources(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    return [_assignment_out(a) for a in get_task_assignments(db, task_id)]


@router.post("/{task_id}/resources", response_model=ResourceAssignmentOut, status_code=status.HTTP_201_CREATED)
def assign_task_resource(
    task_id: int,
    assignment_in: ResourceAssignmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    resource = get_resource(db, assignment_in.resource_id)
    if not resource:
        raise HTTPException(status_code=404, detail="Recurso não encontrado")
    assignment = assign_resource(
        db, task_id, assignment_in.resource_id, assignment_in.allocation_percent, assignment_in.is_coordinator
    )
    return _assignment_out(assignment)


@router.put("/{task_id}/resources/{assignment_id}", response_model=ResourceAssignmentOut)
def update_task_resource(
    task_id: int,
    assignment_id: int,
    assignment_in: ResourceAssignmentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    assignment = get_assignment(db, assignment_id)
    if not assignment or assignment.task_id != task_id:
        raise HTTPException(status_code=404, detail="Atribuição não encontrada")
    assignment = update_assignment(db, assignment, assignment_in.allocation_percent, assignment_in.is_coordinator)
    return _assignment_out(assignment)


@router.delete("/{task_id}/resources/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task_resource(
    task_id: int,
    assignment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_task_access(db, task_id, current_user.id)
    assignment = get_assignment(db, assignment_id)
    if not assignment or assignment.task_id != task_id:
        raise HTTPException(status_code=404, detail="Atribuição não encontrada")
    remove_assignment(db, assignment)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = require_task_access(db, task_id, current_user.id)
    try:
        delete_task(db, task)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Não foi possível excluir a tarefa porque outros registros ainda dependem dela.",
        )
